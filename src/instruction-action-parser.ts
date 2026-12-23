import { withholdingFindingLead } from "./withholding-finding-lead";
import { selectedSymptomOnset } from "./hpsg/symptom-onset-lexicon";
import { selectQualifiedMaterial, selectMeasuredMaterialGroup, selectedMeasuredMaterialGroup, isSelectedProductPurpose, selectProductPurpose, selectAuthoredClockWindow } from "./action-origin";
import { argumentPresentation, type ArgumentPresentation, type PresentationArgument } from "./hpsg/argument-presentation";
import {
  clockHourInRange, DOSE_TARGET_DAYPART_CLOCK_RANGES, DOSE_TARGET_EVENT_MEMBERS, mapIntervalUnit
} from "./timing-period";
import { equalStructuredValues } from "./stable-structure";
import { registerIntrinsicActionDirective } from "./hpsg/action-binding";
import type { HpsgInstructionDirective } from "./hpsg/signature";
import { governedActionComplement, governedPreparationDestination, noteUnresolvedDestination, isClockTimeArgument, ownsProcedureDisplacement } from "./action-complements";
import type { CanonicalSourceSpan } from "./types";
import { coordinateInstructionNominals, selectedMaterialNominal, type SelectedInstructionNominal } from "./hpsg/nominal-coordination";
import type { MedicationDateListMatch } from "./date-interpretation";
import { medicationConditionLexicalFeatures, medicationGuardLeadLexeme, negatesConditionLead } from "./medication-condition";
import { PAIRED_DOSE_SCOPE_MARKERS, lexicalPartsSpan, RESULT_STATE_I18N, longestResultStateSuffix, sequenceConnectorEnd, isPerDoseMarker, DURATION_COMPLETION_LEADS, eventRelativeTimeAt, courseContinuationDurationAt, compactFrequencyParts, doseComparatorNumberAt, doseComparatorPrefixAt, DOSE_COMPARATOR_PREFIXES, MAXIMUM_COUNT_LEAD_FIRST_TOKENS } from "./hpsg/lexical-classes";
import { sharedNegativeActionGroupStart, composePreposedContactTheme, licensesPreposedContactTheme } from "./hpsg/constructions";
import { boundAdviceMaterialReferenceArguments, classifyArgument, hasAdviceArgumentFacts, registeredMedicationMaterialReference, hasMultipleAdviceArgumentHeads, resolveRegisteredAdditionalInstruction, resolveAdviceMannerModifier, resolveAdviceActionStyleArgument, resolveAdviceNominalArgument, resolveCompoundAdviceNominalEndingAt, resolveCompoundAdviceNominalAt } from "./advice";
import {
  siteAbbreviationEnd, suffixedSiteAt, resolveBodySiteLexemeMeaning, isBodySiteNominalModifier, bodySiteModifierNominalAt, bodySiteModifierHasLocativeGovernor,
  buildBodySiteCoding, formBodySiteRestriction, lookupBodySiteDefinition, withoutBodySiteNominalArticles,
  registeredBodySitePrefixes, registeredBodySiteSuffix,
  resolveBodySitePhraseMeaning,
  resolveBodySiteRestrictionPredicate
} from "./body-site-grammar";
import { unilateralBodySiteComplement } from "./body-site-target";
import { lateralizesBodySite } from "./body-site-selection";
import { BODY_SITE_SOURCE_LEAD_PREFIXES, stripBodySiteSourceLead } from "./body-site-context-terminology";
import { dottedDoseUnitAt, lexInput, tokenBoundaryAtOrAfter } from "./lexer/lex";
import { LexKind } from "./lexer/token-types";
import { SHORT_DECIMAL } from "./unicode-patterns";
import { type AnnotatedLexToken, getPrimarySiteMeaningCandidate, hasEventTimingMeaning, hasRouteMeaning, hasSiteMeaningCandidate } from "./lexer/meaning";
import { enforceHouseholdUnitPolicy, getDoseUnitKind, normalizeUnit } from "./unit-lexicon";
import { productRouteHint, compoundProductRouteHint } from "./hpsg/rules/product-route";
import { inferRouteFromContext } from "./context";
import { additionalDoseCoordinationAt, explicitDoseLexicalEnd, hasGovernedRouteAt, phaseAdjustmentAt } from "./hpsg/rules/core-rules";
import { clockSeparatedMeasuredTimeStart, hasPrecedingMedicationAmount, incompleteClockRangeAt } from "./hpsg/quantity-lexicon";
import { onsetArgument, cadenceTimeArgument, dependentRepeatLimit, isCadenceArgument, isRepeatOccurrence, isIndicatedRepeatEvent, isLocalRepeatEvent, repeatAccompaniment, repeatCourse } from "./hpsg/cadence-argument";
import { cadenceFirstImplicitSingleDoseAt, maximumForQuantityEnd, elapsedDurationNominalAt, maximumRangeAt, calendarDateSchedule, ordinalPeriodStageHeaderAt, treatmentRelativePeriodStartAt, coordinatedWeekdayTimeAt, cadenceBoundaryNominalAt, cadenceNominalEnd, closedCadenceNominalEnd, markedCompactCourse, countFrequencyNominalAt, markedCountNominalAt, authoredOccurrenceMaximumAt, singleOccurrencePhraseAt, independentActivityMaximumAt, timingAbbreviationAt, durationNominalAt, eventOffsetQuantityAt, weeklyWeekdayFromSurface, weekdayNominalAt, closedWeekdayAdjunct, weekdayNominalPrefixAt, relatedEventTimingExpression, measuredActionEventEnd, semanticActivityWindowAt, elapsedQualifierClockEnd, timedQuantitySeparator } from "./hpsg/rules/timing-rules";
import { governedWeekdayComplementEnd } from "./hpsg/timing-lexicon";
import { licensesTrailingEventOffset, mealAnchorForDaypart } from "./hpsg/event-lexicon";
import { DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey, EVENT_TIMING_TOKENS, PRODUCT_FORM_HINTS, WORD_FREQUENCIES } from "./maps";
import { isAdviceConditionCue } from "./advice-locale-adapter";
import { eventTimingExpressionAt, qualifiedMealStateNominalEnd, isExplicitPrnClauseLead, isMedicationDoseSlotNominal, medicationDoseSlotNominalEnd, resolveEventTimingExpression, MAX_EVENT_TIMING_EXPRESSION_PARTS, type MedicationDoseSlotEventSelection } from "./event-timing-expression";
import {
  maximumDosePerPeriodAt, maximumDosePeriodAt, maximumConstituentAt,
  maximumCountLeadAt,
  clinicalDurationAt,
  immediateTreatmentOriginAt,
  activityEventNominalAt,
  timedActivityNominalAt,
  medicationAmountAt,
  compoundDoseUnitAt, directDoseUnitAfter, compoundDoseUnitsForHead,
  doseNumberValue,
  doseUnitIndexAfter,
  parseClockToken, unresolvedGovernedClockPoint,
  nextDayOnsetAt,
  isPunctuation,
  plainClinicalNumberAt,
  registeredActivityDayNominalAt
} from "./hpsg/rule-context";
import { resolveSymptomDefinition } from "./symptom-terminology";
import { isMedicationAdministrationMethod, resolveCompoundMedicationMethod } from "./hpsg/method-lexicon";
import { baseLanguageTag, composeLocalizedRecords, localeKeys, localizedValue } from "./localization";
import { inferMedicationLocale, shouldJoinAdjacentSourceTokens, withMedicationSourceI18n } from "./locale-detection";
import { weekdayChoiceLabels, weekdayListLabels } from "./weekday-wording";
import { measuredParticipantRole, quantityOnlyInstructionArgument } from "./action-complements";
import { getInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { cadenceArgumentLabels, clockDoseSlotLabels, clockIntervalLabels, joinLocalizedTokens, medicationDoseSlotNominalLabels, occurrenceCountLabels, recurringEventLabels, registeredTimeArgument } from "./locale-realization";
import {
  BODY_SITE_LOCATIVE_RELATION_ALIASES,
  BODY_SITE_LOCATIVE_RELATION_TOKEN_PARTS,
  relationHasGrammarFeature,
  getAdviceRelationCanonicalSetByGrammarFeature,
  relationHasSemanticClass,
  resolveActionRelationSurface, resolveActionRelationSurfaceCandidates,
  resolveAdviceRelationSurface,
  resolveActionRelationSurfaceByGrammarFeature
} from "./relation-terminology";
import {
  ACTION_COORDINATION_CONNECTORS, ACTION_COORDINATION_CONNECTOR_I18N, ACTION_DISCOURSE_CONNECTORS,
  LIST_SEPARATORS, COMPACT_LIST_SEPARATORS,
  INSTRUCTION_LEADING_SEPARATORS,
  coordinationConnectorKind,
  parseClockAt, clockOperandEndsAt, relativeNoonAt, clockRangeAt, doseIntervalPositionAt, framedClockRangeAt,
  isClockListSeparator, CLOCK_LEAD_TOKENS, previousTimeConcept, matchesTimingAnaphora, TIMING_ANAPHORA_PHRASES,
  DURATION_LEAD_TOKENS,
  ACTION_DIRECTIVE_PREFIXES, ACTION_MODAL_DIRECTIVE_LEADS,
  ACTION_COORDINATED_DIRECTIVE_PREFIXES, coordinatedProhibitionAt,
  DIRECTIVES_BY_FIRST,
  ACTION_DIRECTIVE_SUBJECTS,
  NEGATIVE_ACTION_DIRECTIVE_LEADS,
  ACTION_SEQUENCE_MARKERS, guardConsequentPrefixAt,
  BODY_SITE_ATTRIBUTIVE_MODIFIERS,
  BODY_SITE_PARTITIVE_CONNECTORS,
  AS_NEEDED_LEAD_PHRASES,
  CONNECTORS,
  COURSE_DURATION_UNITS,
  DOSE_NUMBER_WORDS,
  DOSE_PER_TARGET_NOMINAL_PREFIXES,
  DOSE_TOTAL_NOMINAL_PREFIXES,
  DOSE_UNIT_CONNECTORS,
  isInstructionQuantityNominalConnector,
  DOSE_TARGET_SLOT_HEADS, DOSE_INTERVAL_DETERMINERS,
  DOSE_TARGET_MERIDIEM_CLOCK_RANGES,
  POSTNUMERAL_DOSE_MODIFIERS, SUPPLEMENTAL_DOSE_MODIFIERS,
  compactDurationParts,
  EVENT_ARTICLE_TOKENS,
  EVENT_PREPOSITIONS,
  EVENT_OFFSET_ARTICLES,
  EVENT_OFFSET_FRACTIONS,
  INSTRUCTION_DURATION_APPROXIMATION_LEADS,
  INSTRUCTION_START_WORDS,
  CALENDAR_EXCLUSION_TOKENS,
  INSTRUCTION_NOMINAL_ARTICLES,
  WORKFLOW_CONTINUATION_LICENSES,
  MEDICATION_OBJECT_FILLERS,
  MEDICATION_OBJECT_MODIFIERS,
  INSTRUCTION_DURATION_UNITS,
  OCCURRENCE_COUNT_MODIFIERS, OCCURRENCE_COUNT_WORDS,
  PRN_LEADS,
  PRN_STANDALONE_REASON_LEADS,
  MEAL_RELATION_BY_TOKEN,
  MEAL_TIMING_BY_RELATION,
  RANGE_CONNECTORS, RELATIVE_INTERVAL_TRAILING_RELATIONS,
  doseRangeNumberAt,
  MAXIMUM_PERIOD_PREPOSITIONS,
  ROUTE_SITE_PREPOSITIONS,
  NON_OCULAR_DOSE_UNITS,
  OCULAR_ROUTE_CODES,
  SITE_ANCHORS, DESTINATION_NOUN_I18N, REPEATED_TASK_NOUN_I18N,
  SITE_RELATIVE_MARKERS,
  methodAuxiliaryVerbsForLocale
} from "./hpsg/lexical-classes";
import {
  EVERY_INTERVAL_TOKENS,
  FREQUENCY_NUMBER_WORDS,
  FREQUENCY_SIMPLE_WORDS, FREQUENCY_TIMES_WORDS,
  followingCourseDurationHeaderAt,
} from "./hpsg/timing-lexicon";
import {
  argumentFromConceptDefinition,
  isClinicalContact,
  medicationInstructionConceptSpanLimit, normalizeConceptSurface, longestDeclaredResultSuffix,
  registeredConceptSurfaceState,
  configuredInstructionConcept,
  resolveMedicationInstructionConcept,
  modalRepeat, isElapsedRepeatReference,
  repeatObject, repeatMedicationReference, isMedicationDosageFormConcept,
  getMedicationInstructionConcept, listMedicationInstructionConcepts
} from "./instruction-concept-terminology";
import {
  isMedicationInstructionActivityOnlyAlias,
  resolveMedicationInstructionActionCandidate,
  isMedicationWithholdingHeadCandidate,
  medicationInstructionActionTypedWithholdingTarget,
  refineMedicationInstructionWithholdingSense,
  getMedicationInstructionAction, bareProhibitionWording, acceptsElidedRepeatDose,
  cloneMedicationInstructionActionRealizerConfig,
  medicationInstructionActionSemanticComponentsForArgs,
  medicationInstructionActionContextualCodings,
  medicationInstructionActionCodings,
  normalizeActionSurface,
  resolveMedicationInstructionAction,
  resolveMedicationInstructionActionCandidates,
  resolveMedicationInstructionSequenceAction,
  resolveMedicationInstructionSeparableAction,
  hasMedicationInstructionSeparableActionLead,
  actionPhraseSpan, licensesAdministrationDuration, definitionCanRepresentPrimaryAdministration
} from "./instruction-action-terminology";
import {
  AdviceArgument,
  AdviceArgumentRole,
  AdviceForce,
  AdviceFrame,
  AdviceModality,
  AdvicePolarity,
  AdviceRelation,
  EventTiming,
  FhirPeriodUnit,
  MedicationInstructionActionArgumentParser,
  MedicationInstructionActionDefinition,
  MedicationInstructionConceptDefinition,
  ParseOptions,
  TextRange
} from "./types";

export type ActionDefinition = MedicationInstructionActionDefinition;
type Lexeme = ReturnType<typeof lexInput>[number];
// Local action durations include upper bounds; course-duration heads do not.
const ACTION_DURATION_LEAD_TOKENS = getAdviceRelationCanonicalSetByGrammarFeature("includeDuration");
const BOUNDED_DURATION_RELATIONS = new Set(
  [...ACTION_DURATION_LEAD_TOKENS].filter(relation => !DURATION_LEAD_TOKENS.has(relation))
);


export function key(part: Lexeme | undefined): string {
  if (!part) return "";
  const lower = part.canonical ?? part.lower;
  let start = 0, end = lower.length;
  while (lower.charCodeAt(start) === 46) start++;
  while (end > start && lower.charCodeAt(end - 1) === 46) end--;
  return start === 0 && end === lower.length ? lower : lower.slice(start, end);
}

interface ActionMatch {
  definition: ActionDefinition;
  length: number;
  separableParticleIndex?: number;
}

function resultativeLeadAt(
  parts: Lexeme[],
  index: number,
  options?: ParseOptions
): boolean {
  if (key(parts[index]) !== "do") return false;
  const next = parts[index + 1];
  if (!next) return false;
  return resolveMedicationInstructionConcept(key(next), options)?.role === AdviceArgumentRole.Result;
}

function actionAtDirectiveBoundary(parts: Lexeme[], index: number): boolean {
  const previous = parts[index - 1];
  return !previous || /^[,;.!?:]$/u.test(previous.original) ||
    ACTION_SEQUENCE_MARKERS.has(key(previous)) || ACTION_COORDINATION_CONNECTORS.has(key(previous));
}

/** A directive-only surface can exclude a competing nominal only at
 * an occurrence where the same grammar would license that directive. */
export function directiveSurfaceLicensed(parts: Lexeme[], index: number,
  conditionalBoundaryAt?: (index: number) => boolean): boolean {
  return actionAtDirectiveBoundary(parts, index) || actionDirectiveLicenseAt(parts, index) === true ||
    conditionalBoundaryAt?.(index) === true;
}

function directivePrefixIsLicensed(
  parts: Lexeme[], start: number, prefix: (typeof ACTION_DIRECTIVE_PREFIXES)[number]
): boolean {
  return !prefix.requiresDirectiveBoundary ||
    actionAtDirectiveBoundary(parts, ACTION_DIRECTIVE_SUBJECTS.has(key(parts[start - 1])) ? start - 1 : start);
}

/** A declared prefix may lack its directive boundary or coordination license.
 * Keep that negative evidence distinct from an ordinary bare imperative. */
export function actionDirectiveLicenseAt(parts: Lexeme[], index: number): boolean | undefined {
  let licensed: boolean | undefined;
  for (const prefix of ACTION_COORDINATED_DIRECTIVE_PREFIXES) {
    const start = index - prefix.parts.length;
    if (start < 0 || !directivePrefixMatches(parts, start, prefix)) continue;
    const directiveStart = ACTION_DIRECTIVE_SUBJECTS.has(key(parts[start - 1])) ? start - 1 : start;
    const coordinated = !prefix.requiresCoordination ||
      ACTION_COORDINATION_CONNECTORS.has(key(parts[directiveStart - 1])) ||
      LIST_SEPARATORS.has(key(parts[directiveStart - 1]));
    if (coordinated && directivePrefixIsLicensed(parts, start, prefix)) return true;
    licensed = false;
  }
  return licensed;
}

function actionPhraseCandidates(parts: Lexeme[], index: number, length: number): string[] {
  if (index + length > parts.length) return [];
  let canonical = "", spaced = "", contiguousText = "";
  let contiguous = true;
  for (let offset = 0; offset < length; offset += 1) {
    const part = parts[index + offset];
    const normalized = key(part);
    if (!normalized) return [];
    const separator = offset ? " " : "";
    canonical += separator + normalized;
    spaced += separator + part.original;
    if (offset && parts[index + offset - 1].sourceEnd !== part.sourceStart) contiguous = false;
    if (contiguous) contiguousText += part.original;
  }
  const candidates: string[] = [];
  if (canonical.trim()) candidates.push(canonical);
  if (spaced !== canonical && spaced.trim()) candidates.push(spaced);
  if (contiguous && contiguousText !== canonical && contiguousText !== spaced && contiguousText.trim())
    candidates.push(contiguousText);
  return candidates;
}

/** Early candidate evidence keeps a complete nominal intact for typed site
 * selection. HPSG owns its site sign and final clinical attachment. */
function actionCandidateIsAnchoredSiteModifier(
  parts: Lexeme[], index: number, options?: ParseOptions
): boolean {
  if (index === 0 || !isBodySiteNominalModifier(key(parts[index]))) return false;
  const nominal = bodySiteModifierNominalAt(parts, index, options?.siteCodeMap, {
    bodySiteContext: options?.context?.bodySiteContext, allowTerminalModifierInheritance: true
  });
  if (!nominal) return false;
  let anchorIndex = nominal.start - 1;
  while (anchorIndex >= 0 && EVENT_ARTICLE_TOKENS.has(key(parts[anchorIndex]))) anchorIndex--;
  if (anchorIndex >= 0 &&
      (SITE_ANCHORS.has(key(parts[anchorIndex])) || ROUTE_SITE_PREPOSITIONS.has(key(parts[anchorIndex])))) return true;
  for (let start = anchorIndex; start >= 0; start--) {
    const surface = key(parts[start]);
    if (/^[,;.!?:]$/u.test(surface) || ACTION_SEQUENCE_MARKERS.has(surface) ||
        coordinationConnectorKind(surface) !== "unknown") break;
    if (explicitDoseLexicalEnd(parts, start, options, anchorIndex + 1) === anchorIndex + 1) return true;
  }
  return false;
}

function actionCandidateIsPerPeriodGrammar(parts: Lexeme[], index: number): boolean {
  const current = parts[index];
  const next = parts[index + 1];
  const previous = parts[index - 1];
  return Boolean(
    current && next && previous &&
    key(current) === "attach" && key(next) === "day" && key(previous) === "times"
  );
}

/** A declared nonfinite form inside a fronted condition supplies an
 * activity to the predicate. A written consequent boundary or explicit
 * directive still licenses the following administration or procedure. */
export function isInstructionConditionActivity(
  parts: Lexeme[], index: number, definition: ActionDefinition, surface: string
): boolean {
  // A governed infinitive is nonfinite even when its Action lexeme is
  // also an imperative alias. The existing conditional boundary owns it.
  const infinitive = parts[index - 1]?.original.toLowerCase() === "to";
  if ((!infinitive && !isMedicationInstructionActivityOnlyAlias(definition, surface)) ||
      actionDirectiveLicenseAt(parts, index)) return false;
  for (let cursor = index - 1; cursor >= 0; cursor--) {
    const token = parts[cursor];
    if (/^[,;.!?:]$/u.test(token.original) || ACTION_SEQUENCE_MARKERS.has(key(token))) return false;
    if (relationHasGrammarFeature(resolveActionRelationSurface(key(token)), "conditionalTail")) {
      return true;
    }
  }
  return false;
}

function separableActionMatchAt(
  parts: Lexeme[], index: number, options?: ParseOptions, endExclusive = parts.length,
  selectedDefinition?: ActionDefinition
): ActionMatch | undefined {
  const lead = parts[index]?.original ?? "";
  if (selectedDefinition && !selectedDefinition.separableAliases?.length) return undefined;
  if (!hasMedicationInstructionSeparableActionLead(lead, options)) return undefined;
  const selectedLead = selectedDefinition && normalizeActionSurface(lead);
  for (let particleIndex = index + 1; particleIndex < Math.min(endExclusive, index + 9); particleIndex += 1) {
    const particle = parts[particleIndex];
    if (!particle || /^[;.!?]$/u.test(particle.original) || ACTION_SEQUENCE_MARKERS.has(key(particle))) break;
    // A selected coordinated action owns its following particle. Probe its
    // ordinary head without recursively searching for another separable tail.
    if (ACTION_COORDINATION_CONNECTORS.has(key(particle)) &&
        actionMatchAt(parts, particleIndex + 1, options, false, undefined, false, false, endExclusive)) break;
    let definition = selectedDefinition;
    if (definition) {
      // An overridden lead can select only its own declared particle.
      if (!definition.separableAliases?.some(alias =>
        normalizeActionSurface(alias.lead) === selectedLead &&
        normalizeActionSurface(alias.particle) === normalizeActionSurface(key(particle)))) continue;
    } else definition = resolveMedicationInstructionSeparableAction(lead, key(particle), options);
    if (definition) return { definition, length: 1, separableParticleIndex: particleIndex };
  }
  return undefined;
}

export function actionMatchAt(
  parts: Lexeme[],
  index: number,
  options?: ParseOptions,
  includeGovernedActions = false,
  directivePrefixEnd?: number,
  productComplement = false,
  includeSeparable = true,
  endExclusive = parts.length,
  conditionalBoundaryAt?: (index: number) => boolean
): ActionMatch | undefined {
  const current = parts[index];
  const next = parts[index + 1];
  if (actionCandidateIsPerPeriodGrammar(parts, index) || courseContinuationDurationAt(parts, index)) return undefined;
  if (
    current && next &&
    AS_NEEDED_LEAD_PHRASES.has(`${key(current)} ${key(next)}`) &&
    !actionDirectiveLicenseAt(parts, index)
  ) {
    return undefined;
  }
  const previous = parts[index - 1];
  // A matched prefix already owns its final token, including relation-shaped words.
  const governingRelation = previous && index !== directivePrefixEnd
    ? resolveActionRelationSurface(key(previous)) : undefined;
  const maxSpan = actionPhraseSpan(key(current), options, parts, index, endExclusive);
  const afterSequence = Boolean(previous && ACTION_SEQUENCE_MARKERS.has(key(previous)));
  for (let length = maxSpan; length >= 1; length -= 1) {
    const candidates = actionPhraseCandidates(parts, index, length);
    const map = options?.instructionActionMap;
    // Both homographs see the same licensed part boundaries even when
    // the lexer has grouped a quantifier into a single token. Preserve
    // the priority of exact source and canonical Action spellings.
    if (map) for (const marker of PAIRED_DOSE_SCOPE_MARKERS) {
      if (length >= marker.parts.length || lexicalPartsSpan(parts, index, marker.parts) !== length) continue;
      const declared = marker.parts.join(" ");
      if (candidates.indexOf(declared) < 0) candidates.push(declared);
    }
    let selected = map ? resolveMedicationInstructionActionCandidates(candidates, map, afterSequence, length === 1) : undefined;
    // License a configured separable lead on its own spelling first. The
    // other spelling remains available if that interpretation is rejected.
    if (selected?.authoredLead) candidates.reverse();
    for (let i = 0; i < candidates.length; i++) {
      // Try an earlier stock candidate before a later configured spelling.
      // Only a rejected configured match needs the remaining alias lookup.
      if (i && map && selected?.surface === candidates[i - 1])
        selected = resolveMedicationInstructionActionCandidates(candidates.slice(i), map, afterSequence);
      const candidate = candidates[i];
      const lexical = selected?.surface === candidate ? selected.definition
        : afterSequence && !map
          ? resolveMedicationInstructionSequenceAction(candidate) ?? resolveMedicationInstructionActionCandidate(candidate)
          : resolveMedicationInstructionActionCandidate(candidate);
      const joined = length === 1 && lexical?.supportVerb && current
        ? resolveCompoundMedicationMethod(current, next, options, productComplement) : undefined;
      const definition = joined ?? lexical;
      const headLength = joined ? 2 : length;
      if (definition) {
        // A registered product nominal owns its internal action-like head,
        // matching the existing HPSG method admission for the same words.
        if (!joined && compoundProductRouteHint(key(previous), key(current))) continue;
        const selectedSurface = joined ? key(next) : candidate;
        if (isInstructionConditionActivity(parts, index, definition, selectedSurface)) continue;
        const objectLicenses = definition.objectLicensedAliases;
        let licensedObjects: readonly string[] | undefined;
        if (objectLicenses) {
          // Both a source alias and a canonical/localized candidate can name
          // the same definition. Normalizing the spelling cannot discharge
          // the source occurrence's outstanding nominal requirement.
          let authored = parts[index].original;
          for (let token = index + 1; token < index + headLength; token++) {
            if (parts[token - 1].sourceEnd !== parts[token].sourceStart) authored += " ";
            authored += parts[token].original;
          }
          licensedObjects = objectLicenses[normalizeActionSurface(authored)] ??
            objectLicenses[normalizeActionSurface(selectedSurface)];
        }
        if (licensedObjects) {
          let start = index + headLength;
          while (start < endExclusive && INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[start]))) start++;
          if (start >= endExclusive) continue;
          const end = Math.min(endExclusive, start + medicationInstructionConceptSpanLimit(key(parts[start]), options));
          let accepted = false;
          for (let stop = start + 1; stop <= end; stop++) {
            const nominal = resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, stop), options);
            if (nominal && licensedObjects.indexOf(nominal.code) >= 0) { accepted = true; break; }
          }
          if (!accepted) continue;
        }
        if ((definition.directiveOnlyAliases?.indexOf(normalizeActionSurface(selectedSurface)) ?? -1) >= 0 &&
            !directiveSurfaceLicensed(parts, index, conditionalBoundaryAt)) continue;
        // A recognized nominal owns its modifier, even when the modifier is
        // also a verb: "contact lenses" is an object, "open wounds" a site,
        // and "double vision" is diplopia, not an instruction to double a dose.
        // Prefer the existing typed terminology over a bare action candidate;
        // "contact your doctor" and "double the dose" remain valid actions.
        if (length === 1 && next) {
          const phrase = key(current) + " " + key(next);
          const nominal = resolveMedicationInstructionConcept(phrase, options);
          // A registered partitive already selects the following material
          // nominal. Its modifier cannot open a new imperative (of warm water).
          const nominalQuantity = previous && (
            isInstructionQuantityNominalConnector(key(previous)) ||
            instructionQuantityUnitAt(parts, index - 1, index, options) &&
              hasPrecedingMedicationAmount({ tokens: parts, options }, index) ||
            medicationAmountAt({ tokens: parts, options }, index - 1)?.end === index ||
            internalArgument(key(previous), previous.sourceText ?? previous.original, options)?.role === AdviceArgumentRole.Amount);
          // A verb with mixing valence selects the following material as its
          // argument. It modifies that material only as a registered nominal.
          // A declared qualitative Amount or accompaniment likewise selects
          // the following Substance nominal; neither contributes a command.
          const materialHead = (nominalQuantity ||
            relationHasSemanticClass(governingRelation, "accompaniment")) &&
            (nominal?.role === AdviceArgumentRole.Substance || definition.argumentParser !== "mix-substance")
            ? directNominalArgument(key(next), next.original, options) ??
              resolveAdviceNominalArgument(key(next), next.original) : undefined;
          // A configured Material can take the same registered modifier as
          // a Substance in the selected accompaniment. Bare imperatives
          // still license their own objects outside that nominal position.
          const materialNominal = materialHead?.role === AdviceArgumentRole.Substance ||
            definition.materialModifier && nativeDeclaredMaterial(materialHead) &&
              getInstructionActionLocaleAdapter(inferMedicationLocale(current.original))
                .materialQualifier?.position === "before";
          if (materialNominal || nominal?.role === AdviceArgumentRole.Object ||
              nominal?.role === AdviceArgumentRole.Site ||
              resolveSymptomDefinition(phrase, options?.prnReasonMap, options?.symptomMap)) continue;
        }
        // Intrinsic chart candidates retain every registered head. A selected
        // relation and completed Action daughter establish event scope; a later
        // dose or repeated head cannot suppress this lexical candidate.
        if (governingRelation && !includeGovernedActions) {
          const argument = parts[index + headLength];
          const unit = parts[index + headLength + 1];
          let explicitAdministration = Boolean(!definition.procedural && definition.acceptsAmount &&
            argument && (argument.kind === "NUMBER" || argument.kind === "NUMBER_RANGE") &&
            unit && normalizeUnit(key(unit), options));
          // A medication head can own a locative or direct anatomical object.
          // Reuse the resolved-site owner within this action's bounds; a bare
          // activity still remains the governing frame's argument.
          if (!explicitAdministration && !definition.procedural) {
            let end = index + headLength;
            let resolvedSiteEnd = -1;
            for (; end < endExclusive; end += 1) {
              const tail = key(parts[end]);
              const relation = resolveActionRelationSurface(tail);
              if (/^[,;.!?]$/u.test(tail) || ACTION_SEQUENCE_MARKERS.has(tail) ||
                  resolveMedicationInstructionAction(tail, options) ||
                  relation && !relationHasSemanticClass(relation, "locative")) break;
              if (actionHasResolvedSiteBefore(parts, index, end + 1, options, index + headLength))
                resolvedSiteEnd = end + 1;
            }
            if (resolvedSiteEnd >= 0) {
              // A complete undosed event reference stays with its governor
              // when the next head supplies the same action independently.
              // A site prefix followed by an amount or unknown tail cannot
              // establish that complete event boundary.
              const repeated = resolvedSiteEnd === end &&
                relationHasGrammarFeature(governingRelation, "activityFallback") &&
                actionMatchAt(parts, end, options, false, undefined, false, includeSeparable, endExclusive)?.definition.code === definition.code;
              explicitAdministration = !repeated;
            }
          }
          if (!explicitAdministration) continue;
        }
        const first = parts[index];
        const actionLocale = first
          ? baseLanguageTag(options?.locale) ?? inferMedicationLocale(first.original, "en")
          : "en";
        if (!joined && first && methodAuxiliaryVerbsForLocale(actionLocale).has(definition.code)) {
          const next = parts[index + length];
          const nextDefinition = next
            ? resolveMedicationInstructionAction(key(next), options)
            : undefined;
          const nextConcept = next
            ? resolveMedicationInstructionConcept(key(next), options)
            : undefined;
          if (nextDefinition || (definition.code === "give" && nextConcept?.role === AdviceArgumentRole.Result)) {
            continue;
          }
        }
        // A selected particle completes a separable action before its bare head
        // can select a different action (open the patch versus take it off).
        const configured = options?.instructionActionMap &&
          getMedicationInstructionAction(definition.code) !== definition ? definition : undefined;
        const separable = includeSeparable && headLength === 1
          ? separableActionMatchAt(parts, index, options, endExclusive, configured) : undefined;
        if (separable) return separable;
        // A registered compound label may include a separately registered
        // Manner. Preserve its lookup identity while exposing the same actual
        // head and modifier as lexical daughters; distinct definitions stay whole.
        if (!joined && headLength > 1) for (let prefix = headLength - 1; prefix > 0; prefix--) {
          if (!actionPhraseCandidates(parts, index, prefix).some(surface =>
              resolveMedicationInstructionAction(surface, options) === definition)) continue;
          if (actionPhraseCandidates(parts, index + prefix, headLength - prefix).some(surface =>
              resolveMedicationInstructionConcept(surface, options)?.role === AdviceArgumentRole.Manner))
            return { definition, length: prefix };
        }
        return { definition, length: headLength };
      }
    }
  }
  // An Activity registered only as a nominal can supply a coordinated
  // complement or an overt directive's operand. Its support verb must
  // explicitly license the same nonfinite form, never an imperative alias.
  if (current && index < endExclusive && (directivePrefixEnd === index ||
      previous && ACTION_COORDINATION_CONNECTORS.has(key(previous)))) {
    const surface = key(current), activity = resolveMedicationInstructionConcept(surface, options);
    if (activity?.role === AdviceArgumentRole.Activity) {
      const action = resolveMedicationInstructionAction(activity.code, options);
      if (action?.supportVerb && isMedicationInstructionActivityOnlyAlias(action, surface))
        return { definition: action, length: 1 };
    }
  }
  return includeSeparable ? separableActionMatchAt(parts, index, options, endExclusive) : undefined;
}
function sourceFor(parts: Lexeme[], start: number, endExclusive: number, input: string): string {
  const first = parts.slice(start, start + 1)[0];
  const last = parts.slice(endExclusive - 1, endExclusive)[0];
  return first && last ? input.slice(first.sourceStart, last.sourceEnd) : "";
}
function rangeFor(parts: Lexeme[], start: number, endExclusive: number, offset: number): TextRange {
  const first = parts.slice(start, start + 1)[0];
  const last = parts.slice(endExclusive - 1, endExclusive)[0];
  return { start: offset + (first?.sourceStart ?? 0), end: offset + (last?.sourceEnd ?? first?.sourceEnd ?? 0) };
}

export function codingFromSite(text: string, options?: ParseOptions): AdviceArgument | undefined {
  return argumentFromResolvedSite(resolveInstructionSite(text, options), text, options);
}

function resolveInstructionSite(text: string, options?: ParseOptions, allowSiteDeterminer = false) {
  // A complete registered Site can contain the same word as a locative
  // prefix. Remove the prefix only from a compositional daughter.
  const stripped = stripBodySiteSourceLead(text);
  const key = stripped !== text ? normalizeBodySiteKey(text) : undefined;
  const lookupText = key && (lookupBodySiteDefinition(options?.siteCodeMap, key) ||
    DEFAULT_BODY_SITE_SNOMED[key]) ? text : stripped || text;
  return resolveBodySitePhraseMeaning(lookupText, options?.siteCodeMap, {
    bodySiteContext: options?.context?.bodySiteContext,
    allowSiteDeterminer, allowTerminalModifierInheritance: true
  });
}

function argumentFromResolvedSite(
  resolved: ReturnType<typeof resolveBodySitePhraseMeaning>, text: string, options?: ParseOptions, incorporatedSite?: string
): AdviceArgument | undefined {
  if (resolved?.features.kind === "locative" && resolved.spatialRelation && !resolved.coding && !resolved.definition &&
      !resolved.siteI18n && !resolved.nominalWording && !resolved.nominalModifiers?.length && !resolved.restrictions?.length &&
      !resolved.features.qualifier && !resolved.features.target.qualifier &&
      (resolved.features.target.kind !== "partitive" || !resolved.features.target.whole.qualifier)) {
    const target = resolved.features.target;
    const targetMeaning = resolveBodySiteLexemeMeaning(target.canonical, options?.siteCodeMap,
      { allowTerminalModifierInheritance: true }, true);
    const anatomy = targetMeaning?.definition;
    const relation = resolved.spatialRelation;
    // A typed spatial operator on a registered anatomical daughter is a Site,
    // not an opaque Object and not the code of the underlying body part.
    if (relation.targetText && (relation.targetCoding?.code || anatomy)) {
      const result: PresentationArgument = { role: AdviceArgumentRole.Site, text, normalized: resolved.canonical,
        components: [{ role: "head", text: relation.targetText, coding: relation.targetCoding },
          { role: "qualifier", text: relation.relationText, coding: relation.relationCoding }],
        [argumentPresentation]: { kind: "spatial-site", relation, targetLabels: anatomy?.i18n,
          targetWording: targetMeaning?.nominalWording } };
      return result;
    }
  }
  if (!resolved || (!resolved.coding && !resolved.definition && !resolved.siteI18n && !resolved.nominalWording)) return undefined;
  // Stock entries without an explicit display text let the site grammar
  // inflect the localized noun. Retain whole display forms, clinic overrides
  // and already composed nominal modifiers as supplied.
  const labels: Record<string, string> = { en: resolved.englishObjectText, ...resolved.definition?.i18n, ...resolved.siteI18n };
  const definition = resolved.definition;
  const stockObjectWording = definition?.i18n?.en && !definition.text && !resolved.siteI18n?.en &&
    resolved.features.kind === "nominal" && !resolved.nominalModifiers?.length &&
    definition === DEFAULT_BODY_SITE_SNOMED[resolved.resolutionCanonical];
  if (stockObjectWording) labels.en = resolved.englishObjectText;
  const simple = resolved.features.kind === "nominal" && !resolved.features.qualifier &&
    !resolved.spatialRelation && !resolved.nominalModifiers?.length && !resolved.restrictions?.length;
  // The selected compound carries its stock nominal; only its output
  // provider inflects that nominal. Supplied Site labels remain intact.
  const incorporatedStock = simple && incorporatedSite === resolved.canonical && definition &&
    definition === DEFAULT_BODY_SITE_SNOMED[resolved.resolutionCanonical];
  const localized = withMedicationSourceI18n(text, labels);
  const result: PresentationArgument = siteArgument(text, resolved.canonical, definition, resolved.coding, localized, simple);
  const englishObjectWording = localized?.en === resolved.englishObjectText &&
    (stockObjectWording || !resolved.siteI18n?.en && !definition?.i18n?.en) ? resolved.englishObjectWording : undefined;
  if (incorporatedStock) {
    result[argumentPresentation] = { kind: "incorporated-site", baseI18n: labels, englishObjectWording };
  } else if (resolved.nominalWording) {
    result[argumentPresentation] = { kind: "nominal-site", wording: resolved.nominalWording, englishObjectWording };
  } else if (englishObjectWording) {
    result[argumentPresentation] = { kind: "english-object", parts: englishObjectWording };
  }
  return result;
}

function siteArgument(
  text: string, canonical: string, definition: ReturnType<typeof lookupBodySiteDefinition>,
  coding: ReturnType<typeof buildBodySiteCoding>, i18n: AdviceArgument["i18n"], simple: boolean
): AdviceArgument {
  return {
    role: AdviceArgumentRole.Site,
    text,
    normalized: canonical,
    conceptId: canonical,
    ...(definition?.administrationSiteReference && simple ? { administrationSiteReference: true as const } : {}),
    coding,
    codings: coding ? [coding] : undefined,
    ...(definition?.administrationTargetCount !== undefined
      ? { administrationTargetCount: definition.administrationTargetCount } : {}),
    i18n
  };
}

function internalArgument(
  canonical: string,
  sourceText: string,
  options?: ParseOptions
): AdviceArgument | undefined {
  const definition = resolveMedicationInstructionConcept(canonical, options);
  // An explicitly registered anatomical nominal also supplies the Site
  // argument on its action. A caller's own typed concept retains priority.
  if (definition?.role === AdviceArgumentRole.Site && options?.siteCodeMap &&
      (!options.instructionConceptMap || definition === resolveMedicationInstructionConcept(canonical))) {
    const map = options.siteCodeMap, key = normalizeBodySiteKey(canonical);
    const entry = lookupBodySiteDefinition(map, key);
    if (entry?.coding?.code) {
      // Keep ordinary grammatical inflection when the dictionary omits
      // it. Never execute a registered formatter or detector for this
      // extra lexical lookup. A callback supplies no definition by itself.
      if (!options.siteCodeResolvers && !options.siteCodeSuggestionResolvers) {
        const recipient = codingFromSite(sourceText, options);
        if (recipient?.coding?.code === entry.coding.code && recipient.coding.system === entry.coding.system)
          return recipient;
        return argumentFromConceptDefinition(definition, sourceText);
      }
      // A declared whole nominal has its own coding and labels even when
      // a provider makes another surface realization effectful. Require
      // the source and the selected concept to resolve to the same entry.
      let nominal = normalizeBodySiteKey(sourceText);
      if (!lookupBodySiteDefinition(map, nominal) && !DEFAULT_BODY_SITE_SNOMED[nominal])
        nominal = normalizeBodySiteKey(withoutBodySiteNominalArticles(stripBodySiteSourceLead(sourceText)));
      if (key === nominal || lookupBodySiteDefinition(map, nominal) === entry) {
        const coding = buildBodySiteCoding(entry);
        const name = entry.text ? normalizeBodySiteKey(entry.text) : nominal;
        return siteArgument(sourceText, name, entry, coding,
          { en: entry.text ?? sourceText, ...coding?.i18n, ...entry.i18n }, !entry.spatialRelation);
      }
    }
  }
  return definition && argumentFromConceptDefinition(definition, sourceText);
}

/** A complete Time after a list separator is a separate candidate.
 * This also applies when a head inside an Object is provisionally
 * completed as a Result instead of as an independent command. */
function detachedTimeAt(
  parts: Lexeme[], index: number, end: number, sourceText: string, options?: ParseOptions
): AdviceArgument | undefined {
  return relationHasGrammarFeature(actionArgumentRelation(key(parts[index])), "timeComplement")
    ? timeArgumentFromParts(parts, index + 1, end, sourceText, true, options) : undefined;
}

function semanticArgumentBounds(
  parts: Lexeme[],
  start: number,
  endExclusive: number
): { start: number; endExclusive: number } {
  let first = start;
  let end = endExclusive;
  const punctuation = /^[,.;:!?()[\]{}]+$/;
  while (first < end && punctuation.test(parts[first]?.original ?? "")) first += 1;
  while (end > first && punctuation.test(parts[end - 1]?.original ?? "")) end -= 1;
  return { start: first, endExclusive: end };
}

export function trimSemanticText(value: string): string {
  return value
    .replace(/^[\s([{]+/u, "")
    .replace(/[\s)\]}.!,;:]+$/u, "")
    .trim();
}

function trimActionRange(input: string, range: TextRange, offset: number): TextRange {
  let start = range.start;
  let end = range.end;
  while (start < end && /[\s([{]/u.test(input[start - offset] ?? "")) start += 1;
  while (end > start && /[\s)\]}.!,;:]/u.test(input[end - offset - 1] ?? "")) end -= 1;
  return { start, end };
}

export function clockTimeArgument(
  parts: Lexeme[], start: number, end: number, input: string, normalized: string
): AdviceArgument {
  return { role: AdviceArgumentRole.Time, text: trimSemanticText(sourceFor(parts, start, end, input)), normalized };
}

function clockArgumentFromParts(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string,
  offset?: number
): AdviceArgument | undefined {
  // The same bounded clock grammar supplies HPSG schedules and a complete
  // temporal action daughter. Do not turn a clock into an opaque Object.
  const originalEnd = endExclusive;
  ({ start, endExclusive } = semanticArgumentBounds(parts, start, endExclusive));
  // Nominal trimming may already have removed the suffix's final punctuation.
  // The same registered suffix still owns that immediately adjacent token.
  const clock = parseClockAt(parts, start, Math.min(parts.length, originalEnd + 1));
  const clockEnd = clock ? start + clock.tokens.length : start;
  // A complete registered NEXT day/daypart qualifies this Clock. Its own
  // native onset daughter retains the day relation; the selected Action must
  // still own the qualified Clock as Time, including in a coordinated list.
  const nextDay = clock && clockEnd < endExclusive
    ? nextDayOnsetAt(parts, clockEnd, endExclusive) : undefined;
  if (clock && (clockEnd === endExclusive || nextDay?.tokenEnd === endExclusive ||
      clockEnd === endExclusive + 1 && /^[.;!?]$/u.test(parts[endExclusive].original))) {
    const point = clockTimeArgument(parts, start, originalEnd, input, clock.value);
    // The reader needs the complete registered suffix. The Action's
    // Time span excludes the separate clause stop, as its head does.
    if (offset !== undefined) point.span = rangeFor(parts, start, endExclusive, offset);
    return point;
  }
  return undefined;
}

function timeArgumentFromParts(
  parts: Lexeme[], start: number, endExclusive: number, input: string, complete = false, options?: ParseOptions,
  nominalComplement = false, governingRelation?: AdviceRelation
): AdviceArgument | undefined {
  ({ start, endExclusive } = semanticArgumentBounds(parts, start, endExclusive));
  const clock = clockArgumentFromParts(parts, start, endExclusive, input);
  if (clock) return clock;
  const canonicalParts = parts.slice(start, endExclusive).map((part) => key(part));
  // A coordinated nominal must consume its complete daughter; the bounded
  // single-complement path retains its existing event search.
  let first = 0;
  while (EVENT_ARTICLE_TOKENS.has(canonicalParts[first])) first++;
  // Exact caller nominals keep the same precedence as registered stock
  // compounds; a contained generic event cannot replace their selected role.
  const declared = options?.instructionConceptMap &&
    (resolveMedicationInstructionConcept(canonicalParts.join(" "), options) ??
      (first ? resolveMedicationInstructionConcept(canonicalParts.slice(first).join(" "), options) : undefined));
  if (declared?.role === AdviceArgumentRole.MealState ||
      relationHasGrammarFeature(governingRelation, "accompanimentComplement") &&
        (declared?.role === AdviceArgumentRole.Material || declared?.role === AdviceArgumentRole.Substance)) return undefined;
  const relative = !declared
    ? eventRelativeTimeAt({ tokens: parts, options, limit: endExclusive }, start) : undefined;
  if (relative && (governingRelation === undefined || governingRelation === relative.relation)) {
    const { duration } = relative, range = duration.range;
    // Advice quantities have one unit. An admitted unrepresentable range keeps
    // its complete source fallback, without re-entering the contained-event path.
    if (range && range.low?.unit !== range.high?.unit) return undefined;
    const quantity: AdviceArgument["quantity"] = range
      ? { range: { low: range.low?.value, high: range.high?.value }, unit: duration.unit }
      : { value: duration.value, unit: duration.unit,
          ...(duration.comparator ? { comparator: duration.comparator } : {}) };
    const text = trimSemanticText(sourceFor(parts, start, endExclusive, input));
    const sourceLocale = baseLanguageTag(options?.locale) ?? inferMedicationLocale(text, "en");
    return { role: AdviceArgumentRole.Time, text, normalized: relative.timing,
      relation: relative.relation, quantity, i18n: { [sourceLocale]: text } };
  }

  // A coordinated Time can inherit its governing relation from the
  // preceding conjunct. Its own registered nominal still selects the
  // original, complete postfix offset, not a free-standing Duration.
  if (complete && !declared && (governingRelation === AdviceRelation.Before ||
      governingRelation === AdviceRelation.After)) {
    const anchor = eventTimingExpressionAt(parts, start + first);
    const measureStart = anchor && start + first + anchor.length;
    const measure = measureStart !== undefined && measureStart < endExclusive
      ? eventOffsetQuantityAt({ tokens: parts, options, limit: endExclusive }, measureStart) : undefined;
    if (anchor && measure?.next === endExclusive && !measure.ranged && licensesTrailingEventOffset(measure)) {
      const text = trimSemanticText(sourceFor(parts, start, endExclusive, input));
      return { role: AdviceArgumentRole.Time, text, normalized: anchor.timing, relation: governingRelation,
        quantity: { value: measure.value, unit: measure.unit,
          ...(measure.comparator ? { comparator: measure.comparator } : {}) } };
    }
  }

  const weekday = weekdayNominalAt({ tokens: parts, options, limit: endExclusive }, start + first);
  if (weekday?.end === endExclusive) {
    const text = trimSemanticText(sourceFor(parts, start, endExclusive, input));
    const time: AdviceArgument = { role: AdviceArgumentRole.Time, relation: AdviceRelation.On, text };
    if (!weekday.alternative) {
      if (weekday.dayOfWeek.length === 1) time.normalized = weekday.dayOfWeek[0];
      else if (!declared && weekday.dayOfWeek.length > 1) {
        // Translate the selected set only across languages. In particular
        // retain authored recurrence and range wording in its own language.
        const labels = weekdayListLabels(weekday.dayOfWeek);
        labels[inferMedicationLocale(text, "en")] = text;
        time.i18n = labels;
      }
    }
    return time;
  }
  // Both the Action and its Event daughter select the same registered Time.
  // A complete provider nominal does not require a stock spelling as well.
  let event = declared?.role === AdviceArgumentRole.Time ? declared.eventTiming : undefined;
  for (let index = first; event === undefined && index < canonicalParts.length; index += 1) {
    const candidate = resolveEventTimingExpression(canonicalParts, index);
    if (candidate && (!complete || index + candidate.length === canonicalParts.length)) {
      // A contained generic event cannot replace the complete declared nominal.
      if (declared?.role === AdviceArgumentRole.Time && (index > first || index + candidate.length < canonicalParts.length))
        return argumentFromConceptDefinition(declared, trimSemanticText(sourceFor(parts, start, endExclusive, input)));
      if (index > first) {
        // A locative can already govern a complete Site. A recurring
        // Event following it then owns only its own suffix.
        if (index > first + 1 && relationHasSemanticClass(governingRelation, "locative") &&
            EVERY_INTERVAL_TOKENS.has(canonicalParts[index - 1])) {
          if (declared) return undefined;
          if (recurringEventTime(parts, start + index - 1, endExclusive, input, 0, options)) {
            const site = canonicalParts.slice(first, index - 1).join(" ");
            const registered = resolveMedicationInstructionConcept(site, options);
            const key = normalizeBodySiteKey(site);
            if (registered ? registered.role === AdviceArgumentRole.Site :
                lookupBodySiteDefinition(options?.siteCodeMap, key) || DEFAULT_BODY_SITE_SNOMED[key]) return undefined;
          }
        }
        const nominal = resolveCompoundAdviceNominalEndingAt(parts, endExclusive);
        if (nominal?.argument.role === AdviceArgumentRole.MealState) {
          let nominalStart = start;
          while (nominalStart < nominal.start && INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[nominalStart]))) nominalStart++;
          if (nominal.start === nominalStart) return undefined;
        }
      }
      event = candidate.timing;
      break;
    }
    if (complete) break;
  }
  if (!event) return undefined;
  const text = trimSemanticText(sourceFor(parts, start, endExclusive, input));
  if (!text) return undefined;
  // Governed nominal valences keep their complete selected Time complement;
  // event adjuncts and coordinated daughters retain canonical EventTiming.
  if (nominalComplement) {
    const nominal = internalArgument(canonicalParts.slice(first).join(" "), text, options);
    if (nominal?.role === AdviceArgumentRole.Time) return nominal;
  }
  // Keep the selected nominal and its executable timing on the same argument.
  // Distinct registered concepts can legitimately use the same timing code.
  if (declared?.role === AdviceArgumentRole.Time && declared.eventTiming === event)
    return { ...argumentFromConceptDefinition(declared, text), normalized: event };
  return { role: AdviceArgumentRole.Time, text, normalized: event };
}

function siteRelativeMarkerAt(part: Lexeme | undefined): boolean {
  return Boolean(part && (
    SITE_RELATIVE_MARKERS.has(part.lower) || SITE_RELATIVE_MARKERS.has(key(part))
  ));
}

/**
 * Composes a site head with its source-backed relative predicate before the
 * generic action-relation parser can split the two daughters. This is the
 * instruction-valence view of the same BodySiteRestriction used by HPSG site
 * phrases; it never grants the qualified site its head's anatomical coding.
 */
function qualifiedSiteArgumentFromParts(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string,
  options?: ParseOptions,
  outerRelationIndex = -1
): { readonly argument: AdviceArgument; readonly start: number } | undefined {
  for (let markerIndex = start + 1; markerIndex + 1 < endExclusive; markerIndex += 1) {
    if (!siteRelativeMarkerAt(parts[markerIndex])) continue;
    const baseStart = outerRelationIndex >= start && outerRelationIndex < markerIndex &&
      !siteRelativeMarkerAt(parts[outerRelationIndex])
      ? outerRelationIndex + 1
      : start;
    let nominalStart = baseStart;
    while (nominalStart < markerIndex && EVENT_ARTICLE_TOKENS.has(key(parts[nominalStart]))) {
      nominalStart += 1;
    }
    if (nominalStart >= markerIndex) continue;
    const baseText = trimSemanticText(sourceFor(parts, baseStart, markerIndex, input));
    const baseCanonical = parts.slice(nominalStart, markerIndex).map(key).filter(Boolean).join(" ");
    const genericAreaHead = BODY_SITE_SOURCE_LEAD_PREFIXES.some((prefix) =>
      normalizeActionSurface(prefix) === normalizeActionSurface(baseText)
    ) ? internalArgument("area", baseText, options) : undefined;
    const base = internalArgument(baseText, baseText, options) ??
      internalArgument(baseCanonical, baseText, options) ??
      genericAreaHead ??
      codingFromSite(baseText, options);
    if (base?.role !== AdviceArgumentRole.Site) continue;

    const predicateText = trimSemanticText(sourceFor(parts, markerIndex + 1, endExclusive, input));
    const text = trimSemanticText(sourceFor(parts, baseStart, endExclusive, input));
    if (!predicateText || !text) continue;
    const predicate = resolveBodySiteRestrictionPredicate(predicateText);
    const restriction = formBodySiteRestriction(
      predicate,
      undefined,
      trimSemanticText(sourceFor(parts, markerIndex, endExclusive, input))
    );
    if (!predicate.lemma) {
      const sourceLocale = baseLanguageTag(inferMedicationLocale(text, "en")) ?? "en";
      return { start: baseStart, argument: {
        role: AdviceArgumentRole.Site, text, normalized: text, i18n: { [sourceLocale]: text }
      } };
    }

    const sourceLocale = baseLanguageTag(inferMedicationLocale(base.text, "en")) ?? "en";
    const argument: PresentationArgument = {
      role: AdviceArgumentRole.Site, text, normalized: text,
      [argumentPresentation]: { kind: "localized-relative", base, sourceLocale, restriction }
    };
    return { start: baseStart, argument };
  }
  return undefined;
}

/** A complete endpoint definition wins before the locale identifies a
 * resolution qualifier on an independently registered symptom subject. */
function knownResolutionResult(text: string, options?: ParseOptions): AdviceArgument | undefined {
  const complete = resolveSymptomDefinition(text, options?.prnReasonMap, options?.symptomMap);
  if (complete) return {
    role: AdviceArgumentRole.Result, text, normalized: complete.text ?? text,
    coding: complete.coding ? { ...complete.coding } : undefined,
    i18n: { en: complete.text ?? complete.coding?.display ?? text, ...complete.i18n }
  };
  let sourceProvider = getInstructionActionLocaleAdapter(inferMedicationLocale(text));
  let resolution = sourceProvider.parseConditionResolution?.(text);
  if (!resolution && options?.locale) {
    const configured = getInstructionActionLocaleAdapter(options.locale);
    if (configured !== sourceProvider) {
      resolution = configured.parseConditionResolution?.(text);
      if (resolution) sourceProvider = configured;
    }
  }
  if (!resolution) return undefined;
  const subject = resolveSymptomDefinition(resolution.subject, options?.prnReasonMap, options?.symptomMap) ??
    (resolution.nominalSubject ? resolveSymptomDefinition(resolution.nominalSubject,
      options?.prnReasonMap, options?.symptomMap) : undefined);
  if (!subject) return undefined;
  const labels = { en: subject.text ?? subject.coding?.display ?? resolution.subject, ...subject.i18n };
  const result: PresentationArgument = {
    role: AdviceArgumentRole.Result, text, normalized: text,
    components: [
      { role: "head", text: resolution.subject, coding: subject.coding ? { ...subject.coding } : undefined },
      { role: "qualifier", text: "resolved" }
    ],
    [argumentPresentation]: { kind: "condition-resolution",
      labels, sourceLocale: sourceProvider.locale, sourceWording: resolution.wording }
  };
  return result;
}

/** Both a complete nominal and the head of a modified nominal look
 * up the supplied surface before the lexical token normalization. */
function directNominalArgument(
  canonical: string, text: string, options?: ParseOptions
): AdviceArgument | undefined {
  return text === canonical
    ? internalArgument(canonical, text, options)
    : internalArgument(text, text, options) ?? internalArgument(canonical, text, options);
}

function argumentFromParts(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string,
  preferredRole: AdviceArgumentRole | undefined,
  options?: ParseOptions,
  declaredRole?: AdviceArgumentRole.Object | AdviceArgumentRole.Result
): AdviceArgument | undefined {
  if (endExclusive <= start) return undefined;
  const bounds = semanticArgumentBounds(parts, start, endExclusive);
  start = bounds.start;
  endExclusive = bounds.endExclusive;
  if (endExclusive <= start) return undefined;
  const text = trimSemanticText(sourceFor(parts, start, endExclusive, input));
  if (!text) return undefined;
  const canonicalParts: string[] = [];
  let nominalStart = start;
  while (nominalStart < endExclusive && EVENT_ARTICLE_TOKENS.has(key(parts[nominalStart]))) {
    nominalStart += 1;
  }
  for (let index = nominalStart; index < endExclusive; index += 1) {
    const currentKey = key(parts[index]);
    if (currentKey) canonicalParts.push(currentKey);
  }
  const canonical = canonicalParts.join(" ");
  const qualifiedSite = qualifiedSiteArgumentFromParts(
    parts, start, endExclusive, input, options
  );
  if (qualifiedSite) return qualifiedSite.argument;
  const direct = directNominalArgument(canonical, text, options);
  if (direct) {
    // A terminology entry's typed role is stronger evidence than a
    // constructional fallback. The fallback is only for opaque/free text.
    return direct;
  }
  // A declared Object slot keeps an unclassified noun instead of choosing
  // its bare anatomical homonym. Complete concepts and qualified Sites win above.
  let resolvedSite = declaredRole === AdviceArgumentRole.Object ? undefined :
    argumentFromResolvedSite(resolveInstructionSite(text, options, preferredRole === AdviceArgumentRole.Destination), text, options);
  // A transfer can select a locative phrase as its Destination. Preserve
  // the complete governed source while resolving its nominal daughter.
  // Complete registered phrases above and interactive lookups take priority.
  if (!resolvedSite && preferredRole === AdviceArgumentRole.Destination && start + 1 < endExclusive &&
      !text.includes("{") && !text.includes("}") &&
      relationHasSemanticClass(resolveActionRelationSurface(key(parts[start])), "locative")) {
    const nominal = sourceFor(parts, start + 1, endExclusive, input);
    const site = resolveInstructionSite(nominal, options);
    // Deliberately uncoded registered anatomy is still the governed nominal.
    if (site?.coding?.code || site?.definition) resolvedSite = argumentFromResolvedSite(site, text, options);
  }
  if (!resolvedSite && isBodySiteNominalModifier(key(parts[start]))) {
    const nominal = bodySiteModifierNominalAt(parts, start, options?.siteCodeMap, {
      bodySiteContext: options?.context?.bodySiteContext, allowTerminalModifierInheritance: true
    }, endExclusive);
    if (nominal?.start === start && nominal.end === endExclusive)
      resolvedSite = argumentFromResolvedSite(nominal.site, text, options);
  }
  if (resolvedSite) {
    if (preferredRole === AdviceArgumentRole.Destination) resolvedSite.role = AdviceArgumentRole.Destination;
    return resolvedSite;
  }
  const coordinated = coordinatedTypedArgumentFromParts(parts, start, endExclusive, input, options);
  if (coordinated) return coordinated;
  const adviceNominal = resolveAdviceNominalArgument(canonical, text, preferredRole);
  if (adviceNominal) return adviceNominal;
  const style = resolveAdviceActionStyleArgument(canonical, text);
  if (style) return style;
  if (preferredRole === AdviceArgumentRole.Result) {
    const result = knownResolutionResult(text, options);
    if (result) return result;
  }
  // Wording of an ordinary vessel carries no patient Site or coding.
  // Keep its authored span and provisional terminology request intact.
  if (preferredRole === AdviceArgumentRole.Destination) {
    let head = start;
    if (head + 1 < endExclusive &&
        relationHasSemanticClass(resolveActionRelationSurface(key(parts[head])), "locative")) head++;
    if (head + 1 < endExclusive && INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[head]))) head++;
    const labels = head + 1 === endExclusive && DESTINATION_NOUN_I18N.get(key(parts[head]));
    if (labels) return { role: preferredRole, text, normalized: text.toLowerCase(),
      i18n: withMedicationSourceI18n(text, labels) };
  }
  // A resultative complement of a temporal governor needs a lexical
  // state. Complete registered concepts and sites take priority.
  if (preferredRole === AdviceArgumentRole.Result || declaredRole === AdviceArgumentRole.Result) {
    const normalized = text.toLowerCase();
    const labels = RESULT_STATE_I18N.get(normalized);
    if (labels) return { role: AdviceArgumentRole.Result, text, normalized, i18n: labels };
  }
  // A selected dosage-form head can retain one unclassified label daughter.
  // Only the head is coded; the complete labeled product keeps its own source
  // identity, after complete configured/registered nominals have had precedence.
  if ((preferredRole === undefined || preferredRole === AdviceArgumentRole.Object) &&
      nominalStart + 2 === endExclusive && parts[endExclusive - 1].kind === LexKind.Word &&
      !parts[endExclusive - 1].canonical &&
      !resolveMedicationInstructionConcept(key(parts[endExclusive - 1]), options)) {
    const definition = resolveMedicationInstructionConcept(key(parts[nominalStart]), options);
    if (definition?.role === AdviceArgumentRole.Object && isMedicationDosageFormConcept(definition.code)) {
      const head = argumentFromConceptDefinition(definition, sourceFor(parts, nominalStart, nominalStart + 1, input));
      const label = sourceFor(parts, endExclusive - 1, endExclusive, input);
      const i18n = composeLocalizedRecords([head.i18n], ([word]) => `${word} ${label}`);
      return {
        role: AdviceArgumentRole.Object, text, normalized: text.toLowerCase(),
        components: [{ role: "head", text: head.text, coding: head.coding }, { role: "qualifier", text: label }],
        i18n: withMedicationSourceI18n(text, i18n)
      };
    }
  }
  // A bare registered connector has no nominal head. Complete provider and
  // typed nominals above keep precedence over this opaque Object fallback.
  if ((preferredRole === undefined || preferredRole === AdviceArgumentRole.Object) &&
      start + 1 === endExclusive && CONNECTORS.has(key(parts[start]))) return undefined;
  // A coordinator can join activity daughters, but is not an unresolved
  // activity itself. Complete configured/typed nominals above retain priority.
  if ((preferredRole === AdviceArgumentRole.Activity || preferredRole === AdviceArgumentRole.Result) &&
      canonicalParts.length > 0 && canonicalParts.every(part => ACTION_COORDINATION_CONNECTORS.has(part)))
    return undefined;
  const allPartsCanonical = parts
    .slice(start, endExclusive)
    .every((part) => Boolean(part.canonical));
  const opaque = {
    role: preferredRole ?? AdviceArgumentRole.Object,
    text,
    // The canonical token sequence was a lookup candidate, not a selected
    // translation of this unresolved nominal. Keep its source noun complete;
    // registered articles may still be omitted from the display form.
    normalized: allPartsCanonical && canonical
      ? trimSemanticText(sourceFor(parts, nominalStart, endExclusive, input)).toLowerCase()
      : text.toLowerCase()
  };
  return preferredRole === AdviceArgumentRole.Destination ? noteUnresolvedDestination(opaque) : opaque;
}

function argumentCoordinationMembers(parts: Lexeme[], start: number, endExclusive: number):
  Array<{ start: number; end: number; connector: string }> {
  const members: Array<{ start: number; end: number; connector: string }> = [];
  let memberStart = start, connector = "";
  for (let index = start; index < endExclusive; index++) {
    const token = key(parts[index]);
    // A compact list separator coordinates only two complete clocks.
    if (token !== "," && !ACTION_COORDINATION_CONNECTORS.has(token) && !(isClockListSeparator(token) &&
        parseClockAt(parts, memberStart, index)?.tokens.length === index - memberStart &&
        parseClockAt(parts, index + 1, endExclusive))) continue;
    if (index > memberStart) members.push({ start: memberStart, end: index, connector });
    connector = token;
    memberStart = index + 1;
  }
  if (memberStart < endExclusive) members.push({ start: memberStart, end: endExclusive, connector });
  return members;
}

/** A temporal governor can select a complete registered Activity nominal
 * without introducing an executable clock or an opaque connector Time. */
export function knownTemporalActivity(
  parts: Lexeme[], start: number, end: number, input: string, options?: ParseOptions,
  measuredOnly = false
): AdviceArgument | undefined {
  if (start >= end) return undefined;
  const text = trimSemanticText(sourceFor(parts, start, end, input));
  const definition = resolveMedicationInstructionConcept(text, options) ??
    resolveMedicationInstructionConcept(parts.slice(start, end).map(key).join(" "), options);
  if (definition?.role === AdviceArgumentRole.Activity)
    return !measuredOnly || definition.measuredActivity ? argumentFromConceptDefinition(definition, text) : undefined;
  if (measuredOnly) return undefined;
  const argument = definition && argumentFromConceptDefinition(definition, text);
  // A complete administration head can declare its event nominal independently
  // of its imperative alias (including compounds supplied by a locale lexer).
  if (!argument && start + 1 === end) {
    const action = resolveMedicationInstructionAction(key(parts[start]), options);
    const concept = action?.semanticClass === "administration"
      ? action.argumentParserConfig?.implicitMatchedConcept : undefined;
    const implicit = concept ? internalArgument(concept, text, options) : undefined;
    if (implicit?.role === AdviceArgumentRole.Activity) return implicit;
  }
  // A licensed activity head and its complete typed complement form one
  // event nominal; exact whole nominals above retain their selected meaning.
  if (!argument && start + 1 < end) {
    const head = resolveMedicationInstructionConcept(key(parts[start]), options);
    const objectText = trimSemanticText(sourceFor(parts, start + 1, end, input));
    const object = resolveMedicationInstructionConcept(objectText, options) ??
      resolveMedicationInstructionConcept(parts.slice(start + 1, end).map(key).join(" "), options);
    if (head?.role === AdviceArgumentRole.Activity) {
      if (head.verbalAliases && head.verbalAliases.indexOf(key(parts[start])) >= 0 &&
          object?.code === "product") return argumentFromConceptDefinition(head, text);
      // A registered support verb supplies the event's verbal form; the
      // complete Activity complement keeps its own identity and localization.
      if (object?.role === AdviceArgumentRole.Activity &&
          resolveMedicationInstructionAction(head.code, options)?.supportVerb)
        return argumentFromConceptDefinition(object, text);
    }
  }
  return undefined;
}

/** Resolve only a complete declared meal nominal, preserving caller authority. */
function knownMealState(
  parts: Lexeme[], start: number, end: number, input: string, options?: ParseOptions
): AdviceArgument | undefined {
  if (start >= end) return undefined;
  if (options?.instructionConceptMap) {
    const selected = argumentFromParts(parts, start, end, input, undefined, options);
    return selected?.role === AdviceArgumentRole.MealState ? selected : undefined;
  }
  const nominal = resolveCompoundAdviceNominalEndingAt(parts, end);
  if (nominal?.argument.role !== AdviceArgumentRole.MealState) return undefined;
  let nominalStart = start;
  while (nominalStart < nominal.start && INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[nominalStart]))) nominalStart++;
  if (nominalStart !== nominal.start) return undefined;
  return resolveAdviceNominalArgument(canonicalTokenRange(parts, start, end),
    trimSemanticText(sourceFor(parts, start, end, input)));
}

/** A single clock followed by a complete weekday phrase supplies
 * two Time daughters. A caller's complete nominal takes precedence. */
/** A single field under a directional governor can be an incomplete
 * Time. Neither a valid Clock nor a unit-bearing amount has this type. */
export function unresolvedHourAt(parts: Lexeme[], start: number, end: number, options?: ParseOptions): boolean {
  const token = parts[start];
  return start < end && (token.kind === LexKind.TimeLike ||
      token.kind === LexKind.Number && SHORT_DECIMAL.test(key(token))) &&
    !parseClockAt(parts, start) && !resolveMedicationInstructionConcept(key(token), options);
}

function pendingHourArgument(parts: Lexeme[], start: number, offset: number): AdviceArgument {
  return { role: AdviceArgumentRole.Time, text: parts[start].original, span: rangeFor(parts, start, start + 1, offset) };
}

function weekdayAfterClock(
  parts: Lexeme[], nominalStart: number, start: number, limit: number,
  input: string, offset: number, options?: ParseOptions, directed = false
): { point: AdviceArgument; calendar: AdviceArgument; tail: number } | undefined {
  if (start + 1 >= limit) return;
  const clock = parseClockAt(parts, start, limit);
  if (!clock && !(directed && unresolvedHourAt(parts, start, limit, options))) return;
  const tail = start + (clock ? clock.tokens.length : 1);
  if (tail >= limit) return;
  const marker = actionArgumentRelation(key(parts[tail]));
  const marked = marker === AdviceRelation.On || marker === AdviceRelation.In;
  const first = marked ? tail + 1 : tail;
  const days = weekdayNominalAt({ tokens: parts, options, limit }, first);
  if (!days || days.end !== limit || days.alternative) return;
  if (options?.instructionConceptMap) {
    for (const end of [tail, limit]) {
      if (resolveMedicationInstructionConcept(sourceFor(parts, nominalStart, end, input), options) ||
          resolveMedicationInstructionConcept(canonicalTokenRange(parts, nominalStart, end), options)) return;
    }
  }
  const day = timeArgumentFromParts(parts, first, limit, input, true, options, true);
  if (day?.role !== AdviceArgumentRole.Time) return;
  return { point: clock ? { ...clockTimeArgument(parts, start, tail, input, clock.value),
    span: rangeFor(parts, start, tail, offset) } : pendingHourArgument(parts, start, offset),
    calendar: { ...day, relation: marked ? marker : day.relation, span: rangeFor(parts, first, limit, offset) }, tail };
}

function timeArgumentsFromParts(
  parts: Lexeme[], start: number, endExclusive: number, input: string,
  offset: number, relation: AdviceRelation | undefined, singleEnd = endExclusive, options?: ParseOptions,
  nominalComplement = false, complete = false, sharedMealDaypartsEnd?: number
): AdviceArgument[] | undefined {
  // The endpoint of a complete clock interval is not an independent
  // destination or the Amount of an elided positive administration.
  if (start > 0 && (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
    const end = incompleteClockRangeAt({ tokens: parts, limit: endExclusive, options }, start - 1);
    if (end && (!options?.instructionConceptMap ||
        !resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, end), options)))
      return [authoredClockArgument(parts, start - 1, end, input, offset)];
  }
  const markedClock = start > 0 && CLOCK_LEAD_TOKENS.has(key(parts[start - 1]));
  const directed = relation === AdviceRelation.Before || relation === AdviceRelation.After;
  if (directed || markedClock && relation === AdviceRelation.On) {
    // A local clock marker may follow a second governor. Only the
    // complete registered clock or its own calendar can discharge it.
    const particle = directed && CLOCK_LEAD_TOKENS.has(key(parts[start]));
    const first = particle ? start + 1 : start;
    if (directed && first + 1 === singleEnd && unresolvedHourAt(parts, first, singleEnd, options))
      return [{ ...pendingHourArgument(parts, first, offset), relation }];
    const position = weekdayAfterClock(parts, start, first, singleEnd, input, offset, options, directed);
    if (position) return [{ ...position.point, relation }, position.calendar];
    if (particle && first < singleEnd && (!options?.instructionConceptMap ||
        !resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, singleEnd), options))) {
      const clock = clockArgumentFromParts(parts, first, singleEnd, input, offset);
      if (clock) return [{ ...clock, relation }];
    }
  }
  if (markedClock && relation === AdviceRelation.On) {
    const unresolved = unresolvedGovernedClockPoint({ tokens: parts, limit: singleEnd, options }, start - 1, input);
    if (unresolved?.end === singleEnd)
      return [authoredClockArgument(parts, unresolved.start, unresolved.end, input, offset)];
    const window = clockRangeAt(parts, start, endExclusive);
    if (window && (!options?.instructionConceptMap ||
        !resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, window.end), options))) {
      return [{ role: AdviceArgumentRole.Time, authoredPhrase: true, span: rangeFor(parts, start - 1, window.end, offset),
        text: trimSemanticText(sourceFor(parts, start - 1, window.end, input)) }];
    }
  }
  // Two coordinated governors can share one complete registered event.
  if (relationHasGrammarFeature(relation, "activityFallback") &&
      coordinationConnectorKind(key(parts[start])) === "conjunction") {
    const next = resolveActionRelationSurfaceByGrammarFeature(key(parts[start + 1]), "activityFallback");
    if (next && next !== relation && relationHasSemanticClass(next, "temporal") &&
        relationHasSemanticClass(relation, "temporal")) {
      const bounds = semanticArgumentBounds(parts, start + 2, endExclusive);
      const activity = knownTemporalActivity(parts, bounds.start, bounds.endExclusive, input, options);
      if (activity) {
        const span = rangeFor(parts, bounds.start, bounds.endExclusive, offset);
        return [{ ...activity, relation, span }, { ...activity, relation: next, span }];
      }
    }
  }
  const members = argumentCoordinationMembers(parts, start, endExclusive);
  // In an Event followed by a weekday list, the conjunction belongs
  // to the calendar. Preserve each selected day and its own source.
  if (members.length > 1 && singleEnd === endExclusive && members[0].end > start + 1 &&
      (directed || relation === AdviceRelation.On)) {
    const event = eventTimingExpressionAt(parts, start);
    const split = event && start + event.length;
    const days = split && split < members[0].end && weekdayNominalAt({ tokens: parts, options, limit: singleEnd }, split);
    if (event && split && days && days.end === singleEnd && !days.alternative &&
        days.dayOfWeek.length === members.length && (!options?.instructionConceptMap ||
          !resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, singleEnd), options))) {
      const point = timeArgumentFromParts(parts, start, split, input, false, options, nominalComplement, relation);
      if (point?.role === AdviceArgumentRole.Time && point.normalized === event.timing) {
        const result: AdviceArgument[] = [{ ...point, relation, span: rangeFor(parts, start, split, offset) }];
        for (let i = 0; i < members.length; i++) {
          const from = i ? members[i].start : split, end = members[i].end;
          const day = timeArgumentFromParts(parts, from, end, input, false, options, false, AdviceRelation.On);
          if (day?.role !== AdviceArgumentRole.Time || day.normalized !== days.dayOfWeek[i]) break;
          result.push({ ...day, relation: AdviceRelation.On, span: rangeFor(parts, from, end, offset) });
        }
        if (result.length === members.length + 1) return result;
      }
    }
  }
  // A calendar can qualify one complete Event. Its internal
  // conjunction then connects weekdays.
  // Keep the whole authored nominal on the lexical Time.
  function calendarTime(from: number, end: number, shared: boolean): AdviceArgument | undefined {
    const days = weekdayNominalAt({ tokens: parts, options, limit: end }, from);
    if (!days || days.alternative || days.end >= end || shared && days.dayOfWeek.length < 2) return;
    const event = eventTimingExpressionAt(parts, days.end);
    if (!event || days.end + event.length !== end || options?.instructionConceptMap &&
        resolveMedicationInstructionConcept(canonicalTokenRange(parts, from, end), options)) return;
    const time = timeArgumentFromParts(parts, from, end, input, false, options, nominalComplement, AdviceRelation.On);
    if (time?.normalized === event.timing)
      return { ...time, relation: AdviceRelation.On, span: rangeFor(parts, from, end, offset) };
  }
  if (members.length > 1 && relation === AdviceRelation.On && singleEnd === endExclusive) {
    const time = calendarTime(start, endExclusive, true);
    if (time) return [time];
  }
  // Compact event nominals share one list. A measured head with a selected
  // meal relation can also supply its separately written dayparts. In both
  // cases every daughter must close and a whole configured nominal wins.
  if (members.length === 1 && start + 1 < endExclusive &&
      (sharedMealDaypartsEnd !== undefined || parts[start].sourceEnd === parts[start + 1].sourceStart &&
       parts[start].compactEventCoordination && parts[start + 1].compactEventCoordination)) {
    const source = sourceFor(parts, start, endExclusive, input);
    const completeNominal = options?.instructionConceptMap &&
      (internalArgument(source, source, options) ??
        internalArgument(canonicalTokenRange(parts, start, endExclusive), source, options));
    // A complete Activity has the same temporal valence across token boundaries.
    // Keep the selected argument so its adjacent offset stays out of the Object.
    if (completeNominal) return completeNominal.role === AdviceArgumentRole.Time ||
        completeNominal.role === AdviceArgumentRole.MealState ||
        completeNominal.role === AdviceArgumentRole.Activity && relationHasGrammarFeature(relation, "activityFallback")
      ? [{ ...completeNominal, relation, span: rangeFor(parts, start, endExclusive, offset) }] : undefined;
    const adjacent: typeof members = [];
    for (let index = start; index < endExclusive;) {
      const event = eventTimingExpressionAt(parts, index);
      const next = event && index + event.length;
      if (!event || !next || next > endExclusive || (sharedMealDaypartsEnd !== undefined
          ? !mealAnchorForDaypart(event.timing) || registeredArgumentEnd(parts, index, sharedMealDaypartsEnd, input, options) > index
          : !parts[index].compactEventCoordination || index > start && parts[index - 1].sourceEnd !== parts[index].sourceStart)) {
        adjacent.length = 0;
        break;
      }
      adjacent.push({ start: index, end: next, connector: "" });
      index = next;
    }
    if (adjacent.length > 1) members.splice(0, 1, ...adjacent);
  }
  let coordinatedEnd = endExclusive;
  // Bound the Time daughters before selecting their connective. A later
  // nominal relation owns its own words and any coordination within them.
  if (members.length > 1) for (let index = 0; index < members.length; index++) {
    const member = members[index];
    const overt = resolveActionRelationSurfaceByGrammarFeature(key(parts[member.start]), "timeComplement");
    const nextRelation = relationIndex(parts, member.start + (overt ? 1 : 0), member.end, options);
    if (nextRelation < 0) continue;
    member.end = coordinatedEnd = nextRelation;
    members.length = index + 1;
    break;
  }
  const alternative = members.some(member => coordinationConnectorKind(member.connector) === "disjunction");
  const multiple = members.length > 1;
  const times: AdviceArgument[] = [];
  let inheritedRelation = relation;
  // One owner selects complete daughters in both single and coordinated forms.
  // A trailing Immediate has its own span and never inherits the event governor.
  if (!alternative || !relationHasGrammarFeature(relation, "activityFallback")) for (const member of members) {
    let begin = member.start;
    const overt = multiple
      ? resolveActionRelationSurfaceByGrammarFeature(key(parts[begin]), "timeComplement") : undefined;
    if (overt) { inheritedRelation = overt; begin++; }
    const bounds = semanticArgumentBounds(parts, begin, multiple ? member.end : Math.min(member.end, singleEnd));
    if (multiple && !alternative && inheritedRelation === AdviceRelation.On && bounds.start + 1 < bounds.endExclusive) {
      const position = calendarTime(bounds.start, bounds.endExclusive, false);
      if (position) { times.push(position); continue; }
    }
    // A complete local MealState can follow a complete event and its selected
    // postfix offset. Neither constituent donates its source to the other.
    // Exact whole caller nominals still precede this constituent composition.
    const trailingMeal = relationHasGrammarFeature(inheritedRelation, "activityFallback")
      ? resolveCompoundAdviceNominalEndingAt(parts, bounds.endExclusive) : undefined;
    if (trailingMeal?.argument.role === AdviceArgumentRole.MealState && trailingMeal.start > bounds.start) {
      const wholeSource = trimSemanticText(sourceFor(parts, bounds.start, bounds.endExclusive, input));
      const wholeSelected = options?.instructionConceptMap &&
        (internalArgument(wholeSource, wholeSource, options) ??
          internalArgument(canonicalTokenRange(parts, bounds.start, bounds.endExclusive), wholeSource, options));
      let eventStart = bounds.start;
      while (eventStart < trailingMeal.start && EVENT_ARTICLE_TOKENS.has(key(parts[eventStart]))) eventStart++;
      const event = eventTimingExpressionAt(parts, eventStart);
      const eventEnd = event && eventStart + event.length;
      const measured = eventEnd !== undefined && eventEnd < trailingMeal.start
        ? eventOffsetQuantityAt({ tokens: parts, options }, eventEnd) : undefined;
      const meal = !wholeSelected && (eventEnd === trailingMeal.start || measured?.next === trailingMeal.start)
        ? knownMealState(parts, trailingMeal.start, bounds.endExclusive, input, options) : undefined;
      if (meal) {
        const time = timeArgumentFromParts(parts, bounds.start, trailingMeal.start, input, false, options, nominalComplement, inheritedRelation);
        if (time) {
          times.push({ ...time, relation: inheritedRelation,
            span: rangeFor(parts, bounds.start, trailingMeal.start, offset) });
          times.push({ ...meal, span: rangeFor(parts, trailingMeal.start, bounds.endExclusive, offset) });
          continue;
        }
      }
    }
    const leadingImmediate = inheritedRelation === undefined && bounds.start + 1 < bounds.endExclusive &&
      EVENT_TIMING_TOKENS[key(parts[bounds.start])] === EventTiming.Immediate
        ? bounds.start++ : undefined;
    const immediateStart = bounds.endExclusive - 1;
    const trailingImmediate = immediateStart > bounds.start &&
      EVENT_TIMING_TOKENS[key(parts[immediateStart])] === EventTiming.Immediate;
    const preceding = trailingImmediate
      ? timeArgumentFromParts(parts, bounds.start, immediateStart, input, true, options, nominalComplement, inheritedRelation) ??
        (relationHasGrammarFeature(inheritedRelation, "activityFallback")
          ? knownTemporalActivity(parts, bounds.start, immediateStart, input, options) : undefined) ??
        knownMealState(parts, bounds.start, immediateStart, input, options)
      : undefined;
    const daughterEnd = preceding ? immediateStart : bounds.endExclusive;
    const time = preceding ??
      timeArgumentFromParts(parts, bounds.start, daughterEnd, input, multiple || complete, options, nominalComplement, inheritedRelation) ??
      (relationHasGrammarFeature(inheritedRelation, "activityFallback")
        ? knownTemporalActivity(parts, bounds.start, daughterEnd, input, options) : undefined) ??
      knownMealState(parts, bounds.start, daughterEnd, input, options);
    if (!time) {
      // A later independently marked complement belongs to the caller's next
      // relation, not to this already complete temporal conjunction.
      return multiple && !alternative && member.start >= singleEnd && times.length ? times : undefined;
    }
    if (leadingImmediate !== undefined) {
      const local = timeArgumentFromParts(parts, leadingImmediate, leadingImmediate + 1, input, true, options, true)!;
      times.push({ ...local, span: rangeFor(parts, leadingImmediate, leadingImmediate + 1, offset) });
    }
    times.push({ ...time, relation: inheritedRelation ?? time.relation,
      span: rangeFor(parts, bounds.start, daughterEnd, offset) });
    if (preceding) {
      const local = timeArgumentFromParts(parts, immediateStart, bounds.endExclusive, input, true, options, true)!;
      times.push({ ...local, span: rangeFor(parts, immediateStart, bounds.endExclusive, offset) });
    }
  }
  // A weekday before an independently governed event ends its own
  // complement. Do not select half of the neighboring calendar position
  // as part of an opaque Time when its following Day is still open.
  if (alternative && coordinatedEnd < endExclusive && relation === AdviceRelation.On &&
      members.length === 2 && resolveActionRelationSurfaceByGrammarFeature(
        key(parts[coordinatedEnd]), "timeComplement") === AdviceRelation.On) {
    const end = members[0].end, second = members[1].start;
    const governor = resolveActionRelationSurfaceByGrammarFeature(key(parts[second]), "timeComplement");
    const local = weekdayNominalAt({ tokens: parts, options, limit: end }, start);
    const next = weekdayNominalAt({ tokens: parts, options, limit: endExclusive }, coordinatedEnd + 1);
    if (governor && local?.end === end && !local.alternative && next && !next.alternative &&
        !(options?.instructionConceptMap && resolveMedicationInstructionConcept(
          canonicalTokenRange(parts, start, coordinatedEnd), options)) &&
        timeArgumentFromParts(parts, second + 1, coordinatedEnd, input, true, options, false, governor)) {
      const day = timeArgumentFromParts(parts, start, end, input, true, options, nominalComplement, relation);
      if (day) return [{ ...day, relation, span: rangeFor(parts, start, end, offset) }];
    }
  }
  // A licensed choice remains one complete temporal complement.
  if (alternative) {
    const bounds = semanticArgumentBounds(parts, start, coordinatedEnd);
    const complete = argumentFromParts(parts, bounds.start, bounds.endExclusive,
      input, AdviceArgumentRole.Time, options);
    if (!complete) return;
    const argument = { ...complete, role: AdviceArgumentRole.Time, relation,
      span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) };
    // Only an otherwise opaque Time uses its original selected weekday
    // daughters. A complete terminology nominal retains its own authority.
    if (complete.role === AdviceArgumentRole.Time && !complete.i18n && !complete.coding && !complete.conceptId &&
        !complete.codings?.length && !complete.components?.length && times.length === members.length &&
        times.every(time => time.role === AdviceArgumentRole.Time && time.relation === AdviceRelation.On &&
          time.normalized && !time.coding && !time.quantity) &&
        members.every((member, i) => !i || coordinationConnectorKind(member.connector) === "disjunction")) {
      const labels = weekdayChoiceLabels(times.map(time => [time.normalized!]), members.slice(1).map(member => member.connector));
      if (labels) return [{ ...argument, authoredPhrase: true, normalized: labels.en, i18n: labels }];
    }
    return [argument];
  }
  return times.length ? times : undefined;
}

export function coordinatedTypedArgumentFromParts(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string,
  options?: ParseOptions,
  selectedMembers?: readonly { start: number; end: number; connector: string }[]
): AdviceArgument | undefined {
  // A typed coordination is a list of nominal daughters, not a series of
  // new imperatives. A governor owner may already have selected their bounds.
  const members = selectedMembers ? selectedMembers.map(member => ({ ...member }))
    : argumentCoordinationMembers(parts, start, endExclusive);
  // Thai may juxtapose two complete substance nouns without a conjunction.
  // License that construction only with adjacent source characters AND typed
  // substance atoms; arbitrary Thai compounds must stay opaque.
  if (members.length < 2 && endExclusive - start > 1) {
    const contiguousSubstances = parts.slice(start, endExclusive).every((part, offset) =>
      resolveMedicationInstructionConcept(key(part), options)?.role === AdviceArgumentRole.Substance &&
      (offset === 0 || (
        parts[start + offset - 1].sourceEnd === part.sourceStart &&
        shouldJoinAdjacentSourceTokens(parts[start + offset - 1].original, part.original)
      ))
    );
    if (contiguousSubstances) {
      members.length = 0;
      for (let index = start; index < endExclusive; index += 1) {
        members.push({ start: index, end: index + 1, connector: index === start ? "" : "and" });
      }
    }
  }
  if (members.length < 2) return undefined;
  // A final homogeneous coordinator licenses the preceding list of complete
  // registered substances. Preserve a known multiword noun as one daughter.
  const finalConnector = coordinationConnectorKind(members[members.length - 1].connector);
  if ((finalConnector === "conjunction" || finalConnector === "disjunction") &&
      members.every((member, index) => index === 0 || member.connector === "," ||
        coordinationConnectorKind(member.connector) === finalConnector)) {
    for (let index = 0; index < members.length; index++) {
      const member = members[index];
      if (member.end - member.start < 2 || member.end - member.start > 8 ||
          resolveMedicationInstructionConcept(parts.slice(member.start, member.end).map(key).join(" "), options)) continue;
      const nouns = parts.slice(member.start, member.end);
      if (!nouns.every((noun, offset) =>
          resolveMedicationInstructionConcept(key(noun), options)?.role === AdviceArgumentRole.Substance &&
          (!offset || nouns[offset - 1].sourceEnd === noun.sourceStart ||
            /^\s+$/u.test(input.slice(nouns[offset - 1].sourceEnd, noun.sourceStart))))) continue;
      const daughters = nouns.map((_, offset) => ({ start: member.start + offset,
        end: member.start + offset + 1, connector: offset ? "," : member.connector }));
      members.splice(index, 1, ...daughters);
      index += daughters.length - 1;
    }
  }
  const daughters: SelectedInstructionNominal[] = [];
  for (const member of members) {
    const text = trimSemanticText(sourceFor(parts, member.start, member.end, input));
    const canonical = parts.slice(member.start, member.end).map(key).join(" ");
    const argument = internalArgument(canonical, text, options) ?? codingFromSite(text, options) ??
      resolveAdviceNominalArgument(canonical, text) ?? modifiedMaterial(parts, member.start, member.end, input, options);
    if (argument) {
      daughters.push({ argument, connector: member.connector });
      continue;
    }
    // A relative clause is local to this selected daughter. It provides
    // a typed Site without coding the whole phrase as its bare head.
    const qualified = qualifiedSiteArgumentFromParts(parts, member.start, member.end, input, options);
    if (!qualified) return undefined;
    daughters.push({ argument: qualified.argument, connector: member.connector, qualifiedSite: true });
  }
  return coordinateInstructionNominals(
    trimSemanticText(sourceFor(parts, start, endExclusive, input)), daughters);

}

function pushArgument(args: AdviceArgument[], argument: AdviceArgument | undefined): void {
  if (!argument) return;
  if (!args.some((candidate) =>
    candidate.role === argument.role && candidate.text === argument.text && candidate.conceptId === argument.conceptId &&
    candidate.relation === argument.relation
  )) args.push(argument);
}

function tokenBelongsToBodySiteRelationPhrase(
  parts: Lexeme[],
  index: number,
  start: number,
  endExclusive: number
): boolean {
  const tokenKey = key(parts[index]);
  for (const phraseParts of BODY_SITE_LOCATIVE_RELATION_TOKEN_PARTS) {
    for (let position = 0; position < phraseParts.length; position += 1) {
      if (phraseParts[position] !== tokenKey) continue;
      const phraseStart = index - position;
      if (phraseStart < start || phraseStart + phraseParts.length > endExclusive) continue;
      if (phraseParts.every((part, offset) =>
        key(parts[phraseStart + offset]) === part
      )) return true;
    }
  }
  return false;
}

function actionArgumentRelation(
  surface: string,
  preferredSemanticClasses?: readonly string[]
): AdviceRelation | undefined {
  const action = resolveActionRelationSurface(surface, preferredSemanticClasses);
  if (action) return action;
  // The shared relation vocabulary also declares material negation such as
  // WITHOUT for advice. Reuse that constituent instead of interpreting its
  // object as positive WITH material.
  const advice = resolveAdviceRelationSurface(surface);
  return relationHasSemanticClass(advice, "accompaniment") ? advice : undefined;
}

interface DoseSlotTimeCandidate { governorIndex: number; end: number; relation: AdviceRelation }

function relationIndex(parts: Lexeme[], start: number, endExclusive: number, options?: ParseOptions,
  anatomicalAnchors = false, quantityDestinations = false, selectedDoseSlot?: { time?: DoseSlotTimeCandidate }): number {
  const quantityContext = { tokens: parts, options, limit: endExclusive };
  let doseSlotEnd: number | undefined;
  for (let index = start; index < endExclusive; index += 1) {
    const amount = medicationAmountAt(quantityContext, index);
    if (amount) {
      // A selected destination valence owns a relation between two complete
      // amounts. A relation inside one number/unit daughter remains a range.
      const boundary = amount.rangeConnectorIndex;
      if (quantityDestinations && boundary !== undefined &&
          relationHasSemanticClass(actionArgumentRelation(key(parts[boundary])), "locative")) return boundary;
      index = amount.end - 1;
      continue;
    }
    const calendar = weekdayNominalAt(quantityContext, index);
    if (calendar) { index = calendar.end - 1; continue; }
    const lower = key(parts[index]);
    // A registered comparator owns its internal relation tokens for
    // either a scalar or a complete range (including "up to 3–5").
    if (DOSE_COMPARATOR_PREFIXES.has(lower)) {
      const prefix = doseComparatorPrefixAt(parts, index, endExclusive, lower);
      const quantity = (prefix && doseRangeNumberAt(parts, prefix.numericIndex, endExclusive)) ??
        doseComparatorNumberAt(parts, index, endExclusive, lower);
      if (quantity) { index = quantity.numericIndex; continue; }
    }
    const relation = actionArgumentRelation(lower);
    // A bounded temporal relation selects the same scalar or range as its
    // Duration daughter. Otherwise a range-internal connector can be mistaken
    // for the first locative relation and consume the preceding Site.
    if (relationHasGrammarFeature(relation, "includeDuration") &&
        !relationHasGrammarFeature(relation, "durationLead") &&
        !clinicalDurationAt(quantityContext, index + 1, true)) continue;
    if (
      (Boolean(relation) || anatomicalAnchors && SITE_ANCHORS.has(lower)) &&
      (anatomicalAnchors && SITE_ANCHORS.has(lower) ||
        !tokenBelongsToBodySiteRelationPhrase(parts, index, start, endExclusive))
    ) {
      // A relation inside the selected dose-slot nominal modifies that dose;
      // it does not split the action into an opaque head and independent Time.
      if (index > start) {
        doseSlotEnd ??= start + (medicationDoseSlotNominalEnd(
          parts.slice(start, endExclusive).map(key), options) ?? 0);
        if (index < doseSlotEnd) {
          if (selectedDoseSlot && relation && relationHasGrammarFeature(relation, "timeComplement"))
            selectedDoseSlot.time = { governorIndex: index, end: doseSlotEnd, relation };
          index = doseSlotEnd - 1;
          continue;
        }
      }
      return index;
    }
  }
  return -1;
}

// Instructions retain their explicit-zero and bare-article admission while
// sharing the registered cardinal meanings with ordinary HPSG quantities.
const INSTRUCTION_NUMBER_WORDS = new Map(DOSE_NUMBER_WORDS);
for (const article of INSTRUCTION_NOMINAL_ARTICLES) INSTRUCTION_NUMBER_WORDS.delete(article);

interface InstructionQuantityUnitMatch { unit: string; endExclusive: number; }

/** Structural quantity connectors introduce the measured nominal. Quantity
 * modifiers remain part of the nominal's complete authored meaning. */
function instructionQuantityNominalStart(parts: Lexeme[], start: number, end: number): number {
  if (start < end && dottedDoseUnitAt(parts, start - 1) &&
      isInstructionQuantityNominalConnector(key(parts[start + 1]))) start++;
  while (start < end) {
    const current = key(parts[start]);
    if (!isInstructionQuantityNominalConnector(current)) break;
    start++;
  }
  return start;
}

function instructionQuantityHasProductContext(
  parts: Lexeme[],
  start: number,
  endExclusive: number
): boolean {
  const cursor = instructionQuantityNominalStart(parts, start, endExclusive);
  return cursor < endExclusive && Boolean(PRODUCT_FORM_HINTS[key(parts[cursor])]);
}

function instructionQuantityHasResolvedSiteContext(
  parts: Lexeme[],
  endExclusive: number,
  options?: ParseOptions
): boolean {
  const contextualSite = options?.context?.bodySiteContext?.trim();
  if (contextualSite) {
    const resolvedContext = resolveBodySitePhraseMeaning(contextualSite, options?.siteCodeMap, {
      bodySiteContext: contextualSite,
      allowTerminalModifierInheritance: true
    });
    if (resolvedContext?.coding || resolvedContext?.definition) return true;
  }

  const searchEnd = Math.min(parts.length, endExclusive);
  for (let anchorIndex = 0; anchorIndex < searchEnd; anchorIndex += 1) {
    const anchor = key(parts[anchorIndex]);
    if (!SITE_ANCHORS.has(anchor) && !ROUTE_SITE_PREPOSITIONS.has(anchor)) continue;
    const maxSiteEnd = Math.min(searchEnd, anchorIndex + 6);
    for (let siteEnd = anchorIndex + 2; siteEnd <= maxSiteEnd; siteEnd += 1) {
      const siteText = parts
        .slice(anchorIndex + 1, siteEnd)
        .map((part) => part.original)
        .join(" ")
        .trim();
      if (!siteText) continue;
      const resolved = resolveBodySitePhraseMeaning(siteText, options?.siteCodeMap, {
        bodySiteContext: options?.context?.bodySiteContext,
        allowTerminalModifierInheritance: true
      });
      if (resolved?.coding || resolved?.definition) return true;
    }
  }
  return false;
}

function instructionQuantityUnitAt(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  options?: ParseOptions,
  numberEndExclusive = endExclusive
): InstructionQuantityUnitMatch | undefined {
  const compound = compoundDoseUnitAt({ tokens: parts, options, limit: endExclusive }, start);
  if (compound) return { unit: compound.unit, endExclusive: compound.end };
  // The shared unit grammar can extend an ordinary alias with a typed
  // denominator. Use the same bounded extent as the measured nominal.
  const unitContext = { tokens: parts, options, limit: numberEndExclusive };
  let direct = directDoseUnitAfter(unitContext, start);
  // An open dimensional suffix belongs to the complete registered rate
  // or period quantity, not to this shorter medication-Amount reading.
  if (direct && direct.end + 1 < numberEndExclusive) {
    const separator = parts[direct.end], tail = key(parts[direct.end + 1]);
    if ((separator.original === "/" || key(separator) === "per") &&
        (mapIntervalUnit(tail) || clinicalDurationAt(unitContext, direct.end + 1))) direct = undefined;
  }
  const maxSpan = Math.min(3, endExclusive - start);
  const attachedHyphen = parts[start - 1]?.kind === "NUMBER" &&
    parts[start - 1].sourceEnd === parts[start]?.sourceStart && key(parts[start]).startsWith("-");
  for (let span = maxSpan; span >= 1; span -= 1) {
    const surface = parts.slice(start, start + span).map((part) => key(part)).join(" ");
    const unit = normalizeUnit(attachedHyphen ? surface.slice(1) : surface, options);
    if (direct && direct.end > start + span) return { unit: direct.unit, endExclusive: direct.end };
    if (unit) return { unit, endExclusive: start + span };
  }
  if (direct) return { unit: direct.unit, endExclusive: direct.end };
  const candidates = compoundDoseUnitsForHead(key(parts[start]));
  if (!candidates) return undefined;
  for (const compound of candidates) {
    if (!compound.requiresProductContext || compound.tails.length) continue;
    const hasProductContext = instructionQuantityHasProductContext(parts, start + 1, endExclusive);
    const hasRequiredSiteContext = !compound.requiresSiteContext ||
      instructionQuantityHasResolvedSiteContext(parts, endExclusive, options);
    if (hasProductContext && hasRequiredSiteContext) {
      return { unit: compound.unit, endExclusive: start + 1 };
    }
  }
  return undefined;
}

export function parseQuantityArgument(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string,
  offset: number,
  options?: ParseOptions,
  numberEndExclusive = endExclusive
): AdviceArgument | undefined {
  const quantityContext = { tokens: parts, options, limit: numberEndExclusive };
  // A disabled unit does not erase its authored numeric Amount. Recognize the
  // same lexical constituent, then apply the unit policy to its typed value.
  const unitOptions = options?.allowHouseholdVolumeUnits === false
    ? { ...options, allowHouseholdVolumeUnits: true } : options;
  for (let index = start; index < numberEndExclusive; index += 1) {
    const valueToken = parts[index];
    if (!valueToken) continue;
    const amount = medicationAmountAt(quantityContext, index);
    if (amount?.range && amount.unit) return {
      role: AdviceArgumentRole.Amount,
      text: sourceFor(parts, index, amount.end, input),
      normalized: amount.unit,
      quantity: { range: amount.range, unit: amount.unit },
      span: { start: offset + valueToken.sourceStart, end: offset + parts[amount.end - 1].sourceEnd }
    };
    // Reuse the same bounded qualifier lexeme as scalar/infusion HPSG.
    // The graph keeps the original source span, not an exact-dose rewrite.
    const qualified = valueToken.kind === "NUMBER" ? undefined :
      doseComparatorNumberAt(parts, index, numberEndExclusive, key(valueToken));
    const ranged = qualified ? undefined : doseRangeNumberAt(parts, index, numberEndExclusive);
    const plain = !qualified && !ranged && !INSTRUCTION_NOMINAL_ARTICLES.has(key(valueToken))
      ? plainClinicalNumberAt(quantityContext, index, INSTRUCTION_NUMBER_WORDS.get(key(valueToken))) : undefined;
    if (!qualified && !plain && !ranged) continue;
    const numberIndex = qualified?.numericIndex ?? ranged?.numericIndex ?? plain?.numericIndex ?? index;
    const afterNumber = numberIndex + 1;
    const modifier = key(parts[afterNumber]);
    let unitStart = POSTNUMERAL_DOSE_MODIFIERS.has(modifier) ? afterNumber + 1 : afterNumber;
    // The same selected unit connectors belong to the amount in the action
    // frame and in the clinical dose sign.
    if (DOSE_UNIT_CONNECTORS.has(unitStart === afterNumber ? modifier : key(parts[unitStart])))
      unitStart = doseUnitIndexAfter(quantityContext, unitStart) ?? unitStart;
    const compactUnit = qualified?.rawUnit ? normalizeUnit(qualified.rawUnit, unitOptions) : undefined;
    const unitMatch = qualified?.rawUnit
      ? compactUnit ? { unit: compactUnit, endExclusive: numberIndex + 1 } : undefined
      : instructionQuantityUnitAt(parts, unitStart, endExclusive, unitOptions, numberEndExclusive);
    if (!unitMatch || unitMatch.endExclusive > numberEndExclusive) continue;
    const unitToken = parts[unitMatch.endExclusive - 1];
    if (!unitToken) continue;
    const unit = enforceHouseholdUnitPolicy(unitMatch.unit, options);
    if (qualified || plain) {
      const value = qualified?.value ?? plain?.value;
      return {
        role: AdviceArgumentRole.Amount,
        text: sourceFor(parts, index, unitMatch.endExclusive, input),
        normalized: unit,
        quantity: { value, unit, ...(qualified ? { comparator: qualified.comparator } : {}) },
        span: { start: offset + valueToken.sourceStart, end: offset + unitToken.sourceEnd }
      };
    }
    if (ranged) {
      return {
        role: AdviceArgumentRole.Amount,
        text: sourceFor(parts, index, unitMatch.endExclusive, input),
        normalized: unit,
        quantity: { range: ranged.range, unit },
        span: { start: offset + valueToken.sourceStart, end: offset + unitToken.sourceEnd }
      };
    }
  }
  return undefined;
}

function durationUnitFromKey(unitKey: string): string | undefined {
  return INSTRUCTION_DURATION_UNITS.get(unitKey);
}

function shortProcedureDurationUnit(unitKey: string): FhirPeriodUnit | undefined {
  const unit = durationUnitFromKey(unitKey);
  return unit === FhirPeriodUnit.Second || unit === FhirPeriodUnit.Minute || unit === FhirPeriodUnit.Hour
    ? unit : undefined;
}

/** "จนครบ 7 วัน" states the course length, which the schedule owns. It is
 * not a condition the Action waits for. */
function completesStatedLength(parts: Lexeme[], lead: number, end: number, input: string, offset: number): boolean {
  return DURATION_COMPLETION_LEADS.some(words => words.every((word, i) =>
    lead + i < end && key(parts[lead + i]) === word) &&
    durationArgumentAt(parts, lead + words.length, end, input, offset) !== undefined);
}

export function durationArgumentAt(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string,
  offset: number,
  shortProcedure?: { courseAdmissibleMixedUnits?: true }
): AdviceArgument | undefined {
  const unitForSurface = shortProcedure ? shortProcedureDurationUnit : durationUnitFromKey;
  const following = followingCourseDurationHeaderAt(parts, start);
  if (following && (shortProcedure || following.tokenEnd > endExclusive)) return undefined;
  if (following?.implicitSingle) {
    const unit = unitForSurface(key(parts[following.valueIndex])) ?? mapIntervalUnit(key(parts[following.valueIndex]));
    if (!unit) return undefined;
    return { role: AdviceArgumentRole.Duration,
      text: sourceFor(parts, start, following.tokenEnd, input), normalized: `1 ${unit}`,
      quantity: { value: 1, unit }, span: {
        start: offset + parts[start].sourceStart,
        end: offset + parts[following.tokenEnd - 1].sourceEnd
      } };
  }
  let cursor = following?.valueIndex ?? start;
  // A licensed duration lead belongs to the same source-backed constituent
  // as its numeric daughter. Keeping `for` with article, word-number, and
  // numeric quantities prevents regimen timing from reclaiming only part of
  // a procedural duration.
  const durationLead = parts[cursor];
  if (durationLead && ACTION_DURATION_LEAD_TOKENS.has(key(durationLead))) {
    cursor += 1;
  }
  // The shared duration owner retains qualifiers and complete repeated-unit
  // ranges before any legacy scalar fallback can claim their first endpoint.
  const measured = clinicalDurationAt({ tokens: parts, limit: endExclusive }, cursor, true,
    shortProcedure ? shortProcedureDurationUnit : undefined);
  if (measured) {
    const range = measured.range;
    const mixedUnits = range && range.low?.unit !== range.high?.unit;
    if (shortProcedure && mixedUnits && range.low?.unit && range.high?.unit &&
        COURSE_DURATION_UNITS.has(range.low.unit) && COURSE_DURATION_UNITS.has(range.high.unit)) {
      shortProcedure.courseAdmissibleMixedUnits = true;
    }
    const quantity: AdviceArgument["quantity"] = mixedUnits ? undefined : range
      ? { range: { low: range.low?.value, high: range.high?.value }, unit: measured.unit }
      : { value: measured.value, unit: measured.unit,
          ...(measured.comparator ? { comparator: measured.comparator } : {}) };
    // This advice quantity has one unit. A mixed-unit duration stays complete
    // source-backed text rather than rewriting either authored endpoint.
    return {
      role: AdviceArgumentRole.Duration,
      text: sourceFor(parts, start, measured.end, input),
      ...(quantity ? { quantity, normalized: range
        ? `${range.low?.value}-${range.high?.value} ${measured.unit}`
        : `${measured.comparator ?? ""}${measured.value} ${measured.unit}` } : {}),
      span: { start: offset + parts[start].sourceStart, end: offset + parts[measured.end - 1].sourceEnd }
    };
  }
  const compactToken = parts[start];
  const compact = compactToken ? compactDurationParts(key(compactToken)) : undefined;
  const compactUnit = compact ? unitForSurface(compact.unitSurface) : undefined;
  if (compact && compactToken && compactUnit) return {
    role: AdviceArgumentRole.Duration,
    text: sourceFor(parts, start, start + 1, input),
    normalized: `${compact.value} ${compactUnit}`,
    quantity: { value: compact.value, unit: compactUnit },
    span: { start: offset + compactToken.sourceStart, end: offset + compactToken.sourceEnd }
  };
  const lead = parts[cursor];
  if (lead && INSTRUCTION_DURATION_APPROXIMATION_LEADS.has(key(lead))) cursor += 1;
  const valueToken = parts[cursor];
  if (!valueToken) return undefined;
  const rangeConnector = parts[cursor + 1];
  const rangeHigh = parts[cursor + 2];
  const rangeUnitToken = parts[cursor + 3];
  const separatedRange = !following &&
    valueToken.kind === "NUMBER" && valueToken.value !== undefined &&
    rangeConnector && RANGE_CONNECTORS.has(key(rangeConnector)) &&
    rangeHigh?.kind === "NUMBER" && rangeHigh.value !== undefined &&
    rangeUnitToken && unitForSurface(key(rangeUnitToken));
  if (separatedRange) {
    const unit = unitForSurface(key(rangeUnitToken)) as string;
    return {
      role: AdviceArgumentRole.Duration,
      text: sourceFor(parts, start, cursor + 4, input),
      normalized: `${valueToken.value}-${rangeHigh.value} ${unit}`,
      quantity: { range: { low: valueToken.value, high: rangeHigh.value }, unit },
      span: { start: offset + parts[start].sourceStart, end: offset + rangeUnitToken.sourceEnd }
    };
  }
  let unitIndex = following ? following.tokenEnd - 1 : cursor + 1;
  const possibleArticle = parts[unitIndex];
  if (possibleArticle && EVENT_OFFSET_ARTICLES.has(key(possibleArticle))) {
    unitIndex += 1;
  }
  const unitToken = parts[unitIndex];
  if (!unitToken || unitIndex >= endExclusive) return undefined;
  const unit = unitForSurface(key(unitToken)) ?? (following ? mapIntervalUnit(key(unitToken)) : undefined);
  if (!unit) return undefined;

  let quantity: AdviceArgument["quantity"] | undefined;
  let normalizedValue: string | number | undefined;
  if (following?.range) {
    quantity = { range: following.range, unit };
    normalizedValue = following.range.low + "-" + following.range.high;
  } else if (valueToken.kind === "NUMBER" && valueToken.value !== undefined) {
    quantity = { value: valueToken.value, unit };
    normalizedValue = valueToken.value;
  } else if (valueToken.kind === "NUMBER_RANGE") {
    const range = valueToken.original.match(/^([0-9]+(?:\.[0-9]+)?)[-–—]([0-9]+(?:\.[0-9]+)?)$/);
    if (range) {
      quantity = { range: { low: Number(range[1]), high: Number(range[2]) }, unit };
      normalizedValue = valueToken.original;
    }
  } else {
    const fraction = EVENT_OFFSET_FRACTIONS.get(key(valueToken)) ??
      DOSE_NUMBER_WORDS.get(key(valueToken)) ??
      FREQUENCY_NUMBER_WORDS[key(valueToken)];
    if (fraction !== undefined) {
      quantity = { value: fraction, unit };
      normalizedValue = fraction;
    }
  }
  if (!quantity || normalizedValue === undefined) return undefined;
  return {
    role: AdviceArgumentRole.Duration,
    text: sourceFor(parts, start, unitIndex + 1, input),
    normalized: `${normalizedValue} ${unit}`,
    quantity,
    span: { start: offset + parts[start].sourceStart, end: offset + unitToken.sourceEnd }
  };
}

function parseAnyDurationArgument(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string,
  offset: number
): AdviceArgument | undefined {
  for (let index = start; index < endExclusive; index += 1) {
    const parsed = durationArgumentAt(parts, index, endExclusive, input, offset);
    if (parsed) return parsed;
  }
  return undefined;
}

function parseDurationArgument(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string,
  offset: number
): AdviceArgument | undefined {
  for (let index = start; index + 1 < endExclusive; index += 1) {
    if (!ACTION_DURATION_LEAD_TOKENS.has(key(parts[index]))) continue;
    const parsed = durationArgumentAt(parts, index + 1, endExclusive, input, offset);
    if (parsed) return parsed;
  }
  return undefined;
}

function partIndexAfterAbsoluteSourceEnd(
  parts: Lexeme[],
  sourceEnd: number,
  offset: number,
  start = 0
): number | undefined {
  const relative = sourceEnd - offset;
  const index = tokenBoundaryAtOrAfter(parts, "sourceEnd", relative, start);
  return parts[index]?.sourceEnd === relative ? index + 1 : undefined;
}

function partIndexForAbsoluteSourceStart(
  parts: Lexeme[],
  sourceStart: number,
  offset: number
): number | undefined {
  const relative = sourceStart - offset;
  const index = tokenBoundaryAtOrAfter(parts, "sourceStart", relative);
  return parts[index]?.sourceStart === relative ? index : undefined;
}

function preferredRinseRole(relation: AdviceRelation | undefined): AdviceArgumentRole | undefined {
  if (relation === undefined) return undefined;
  return relationHasGrammarFeature(relation, "rinseTimeComplement")
    ? AdviceArgumentRole.Time
    : relationHasSemanticClass(relation, "temporal")
      ? AdviceArgumentRole.Result : AdviceArgumentRole.Substance;
}

type RouteEndAt = (start: number, compound: boolean, required?: ActionDefinition["verbRouteHint"]) => number | undefined;

interface ActionArgumentParseContext {
  boundedDose?: ReturnType<typeof boundedClockDoseNominal>;
  routeEndAt?: RouteEndAt;
  definition: ActionDefinition;
  parts: Lexeme[];
  actionIndex: number;
  argumentStart: number;
  segmentEnd: number;
  input: string;
  offset: number;
  options?: ParseOptions;
  polarity?: AdvicePolarity;
  modality?: AdviceFrame["modality"];
  relation?: AdviceRelation;
  relIndex: number;
  relationTargetEnd: number;
  conditionalTail: boolean;
  relationTimes?: AdviceArgument[];
  accompaniment?: AdviceArgument;
  amount?: AdviceArgument;
  duration?: AdviceArgument;
  interleavedCadence?: TextRange;
  measuredCompanions?: AdviceArgument;
  firstAdministrationTime?: AdviceArgument;
  separableParticleIndex?: number;
}
interface MaterialAtQuantityBoundary { argument: AdviceArgument; quantityStart: number }
/** Source-side lexical valence, consumed before any chart combination. The
 * material enters a selected frame only when the adjacent Rate is proven. */
const materialsAtQuantityBoundary = new WeakMap<AdviceFrame, MaterialAtQuantityBoundary>();
export function materialAtQuantityBoundary(frame: AdviceFrame) {
  return materialsAtQuantityBoundary.get(frame);
}
interface ParsedActionArguments {
  rateMaterial?: MaterialAtQuantityBoundary;
  args: AdviceArgument[];
  semanticEnd?: number;
  tailRelationIndex?: number;
  /** A course after the second governed complement closes the whole Event. */
  trailingCourse?: AdviceArgument;
  ownsFrameRelation?: true;
  ownsAmount?: true;
}
type ActionArgumentParser = (context: ActionArgumentParseContext) => ParsedActionArguments;
/** A bare numeral may be the whole direct nominal of Repeat.
 * Determiners, marked counts and units select other constructions. */
function repeatNumeral(parts: Lexeme[], start: number, end: number, options?: ParseOptions) {
  if (start >= end || INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[start]))) return;
  const number = plainClinicalNumberAt({ tokens: parts, options, limit: end }, start);
  return number && number.numericIndex + 1 === end ? number : undefined;
}

/** A dose-defining Repeat still requires an actual measure.
 * An unmeasured count can take a procedural noun or stand alone.
 * Either nominal can select its own position, course and indication. */
function dependentRepeatPosition(
  definition: ActionDefinition, parts: Lexeme[], start: number, end: number, options?: ParseOptions
): boolean {
  return definition.semanticClass === "repeat" &&
    (!definition.definesDose || countedProcedureObject(parts, start, end, options) ||
      start < end && FREQUENCY_SIMPLE_WORDS[key(parts[start])] !== undefined);
}

/** A unit-bearing amount can modify an unknown nominal on either
 * side. The complete Object, not that embedded amount, is selected by
 * Repeat. Keep this ambiguity local to the licensing lexical daughter. */
function possibleMeasuredRepeatObject(
  frame: AdviceFrame, parts: Lexeme[], start: number, input: string, options?: ParseOptions
): AdviceArgument | undefined {
  // A unitless numeral can fill a separate nominal before a
  // governed Event or companion. Its possible quantity keeps
  // supply open, without inheriting a unit or authorizing a Dose.
  if (frame.polarity === AdvicePolarity.Negate) return;
  const count = frame.args[0], event = frame.args[1];
  if (count?.role === AdviceArgumentRole.Object && count.span && !hasAdviceArgumentFacts(count) &&
      count.span.start === parts[start]?.sourceStart) {
    const stop = partIndexAfterAbsoluteSourceEnd(parts, count.span.end, 0, start);
    if (stop !== undefined && (event
        ? event.authoredPhrase && isLocalRepeatEvent(event) || isRepeatOccurrence(event) || repeatAccompaniment(event) ||
          // A lexical cadence can already precede the local Event.
          // Its own unit never resolves the preceding bare number.
          isCadenceArgument(event) && event.span?.start === parts[stop]?.sourceStart &&
            (frame.args.some(isIndicatedRepeatEvent) || frame.args.some(repeatCourse))
        : stop === start + 1 && closedCadenceNominalEnd({ tokens: parts, options }, stop) !== undefined)) {
      const number = repeatNumeral(parts, start, stop, options);
      if (number) return { role: AdviceArgumentRole.Amount, text: count.text,
        span: count.span, quantity: { value: number.value } };
      // A marked occurrence count measures repetitions, never
      // medication units. Its exact Time still leaves the amount
      // needed for those repetitions unresolved.
      const occurrence = countFrequencyNominalAt({ tokens: parts, options, limit: stop }, start);
      if (occurrence?.end === stop && occurrence.schedule.count) return {
        role: AdviceArgumentRole.Time, text: count.text, span: count.span, quantity: { value: occurrence.schedule.count }
      };
    }
    // An unresolved continuation of that same Event cannot make
    // supply definite. An exact provider nominal still owns its count.
    if (!event && stop !== undefined && start + 1 < stop && EVERY_INTERVAL_TOKENS.has(key(parts[start + 1]))) {
      const number = repeatNumeral(parts, start, start + 1, options);
      if (number && repeatPositionTail(parts, start + 1, stop, input, options) !== undefined &&
          registeredArgumentEnd(parts, start + 1, stop, input, options, AdviceArgumentRole.Object) === start + 1)
        return { role: AdviceArgumentRole.Amount, text: parts[start].original,
          span: rangeFor(parts, start, start + 1, 0), quantity: { value: number.value } };
    }
  }
  // The selected Object owns its embedded measure regardless of
  // how many temporal daughters have already joined this action.
  // A following adjunct is outside the nominal's source range.
  const object = frame.args[0];
  if (!object || object.role !== AdviceArgumentRole.Object) return;
  // A registered nominal on a dependent Repeat may contain a measure.
  // Preserve its code and record the contained Amount for review.
  if (options?.instructionConceptMap && object.coding && object.span &&
      object.span.start === parts[start]?.sourceStart) {
    const end = partIndexAfterAbsoluteSourceEnd(parts, object.span.end, 0, start);
    if (end === undefined) return;
    // Modality already makes this Repeat dependent. Its coded Object
    // still hides a possible measure from the direct Amount slot.
    // Otherwise require the indication, allowing an intervening Event.
    if (!modalRepeat(frame)) {
      const time = frame.args[1];
      if (frame.args.length !== 1 && !(frame.args.length === 2 &&
          (isElapsedRepeatReference(time) || isLocalRepeatEvent(time)))) return;
      const edge = time?.span && time.span.start >= object.span.end
        ? partIndexAfterAbsoluteSourceEnd(parts, time.span.end, 0, end) : end;
      if (edge === undefined || !isExplicitPrnClauseLead(parts, edge)) return;
    }
    const amount = parseQuantityArgument(parts, start, end, input, 0, options);
    if (!amount?.quantity?.unit || !amount.span) return;
    if (amount.span.start === object.span.start && amount.span.end === object.span.end) return amount;
    // A clinic may register a measured product as one Object. Require a
    // nominal head beside the measure: a Time inside that registered
    // phrase is not a product head. Keep the whole code and no new Dose.
    const noun = measuredNominalRange(parts, start, end, amount);
    if (!noun) return;
    const role = declaredNominalRole(parts, noun.start, noun.end, input, options);
    if (role === AdviceArgumentRole.Object || role === AdviceArgumentRole.Theme || role === AdviceArgumentRole.Substance ||
        role === undefined && !actionArgumentRelation(key(parts[noun.start])) &&
          unregisteredMediumNoun(parts, noun.start, noun.end, options)) return amount;
    return;
  }
  return embeddedRepeatMeasure(object, parts, start, input, options)?.amount;
}

function embeddedRepeatMeasure(
  object: AdviceArgument, parts: Lexeme[], start: number, input: string, options?: ParseOptions,
  supplied?: AdviceArgument
): { amount: AdviceArgument; head?: AdviceArgument } | undefined {
  const span = object.span;
  if (!span || object.role !== AdviceArgumentRole.Object || hasAdviceArgumentFacts(object) ||
      parts[start]?.sourceStart !== span.start) return;
  const end = partIndexAfterAbsoluteSourceEnd(parts, span.end, 0, start);
  if (end === undefined || end <= start + 1) return;
  // Retain the entire source even when the measure only belongs to
  // one conjunct. The evidence establishes uncertainty, not a total.
  for (const member of argumentCoordinationMembers(parts, start, end)) {
    const context = { tokens: parts, options, limit: member.end };
    for (let i = member.start; i < member.end; i++) {
      const measure = medicationAmountAt(context, i);
      if (!measure?.unit || i !== member.start && measure.end !== member.end) continue;
      if (i === start && measure.end === end) return;
      const nounStart = i === member.start ? measure.end : member.start;
      const nounEnd = i === member.start ? member.end : i;
      let head: AdviceArgument | undefined;
      if (nounStart < nounEnd) {
        const noun = argumentFromParts(parts, nounStart, nounEnd, input, undefined, options);
        if (!noun) continue;
        // A registered Amount slot can also select a product head.
        // It must be the complete remainder of the same nominal.
        if (supplied && member.start === start && member.end === end && noun.coding && repeatObject(noun)) head = noun;
        else if (!unresolvedObjectArgument(noun) || hasAdviceArgumentFacts(noun)) continue;
      }
      const amount = supplied ?? parseQuantityArgument(parts, i, measure.end, input, 0, options);
      if (amount?.quantity?.unit === measure.unit && amount.span?.start === parts[i].sourceStart &&
          amount.span.end === parts[measure.end - 1].sourceEnd) return { amount, head };
    }
  }
}

function unresolvedObjectArgument(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Object && !argument.conceptId &&
    !argument.coding?.code && !argument.codings?.length && !argument.i18n && !argument.quantity;
}
/** The selected nominal owns its one registered restrictor; realization
 * composes that fact without assigning a code to the authored whole object. */
type DeterminerPresentation = Extract<ArgumentPresentation, { kind: "object-determiner" }>;

function hasDeterminerWording(labels: Readonly<Record<string, string>> | undefined): boolean {
  for (const locale of localeKeys(labels)) {
    if (localizedValue(labels, locale) !== undefined &&
        getInstructionActionLocaleAdapter(locale).realizeObjectDeterminer) return true;
  }
  return false;
}

// The original registered Time inside a dose nominal is a qualifier,
// never a second Event administered to the patient.
const DOSE_SLOT_CONCEPTS = new Map<EventTiming, NonNullable<AdviceArgument["components"]>[number]>();
for (const term of listMedicationInstructionConcepts())
  if (term.role === AdviceArgumentRole.Time && term.eventTiming && term.coding)
    DOSE_SLOT_CONCEPTS.set(term.eventTiming, { role: "qualifier", text: term.display, coding: term.coding });

function selectedDoseSlotObjectLabels(
  selected: MedicationDoseSlotEventSelection, source: string, preserveSource = true
): { labels: Readonly<Record<string, string>>; presentation?: DeterminerPresentation } | undefined {
  if (!selected.timing) return undefined;
  // A directional target keeps its governor. HS already denotes Before Sleep.
  if (selected.relation && !relationHasGrammarFeature(selected.relation, "directTimeRealization") &&
      !(selected.relation === AdviceRelation.Before && selected.timing === EventTiming["Before Sleep"])) return undefined;
  const labels = medicationDoseSlotNominalLabels(selected.timing);
  if (!labels) return undefined;
  if (!selected.restrictive) return { labels };
  if (!hasDeterminerWording(labels)) return undefined;
  const locale = inferMedicationLocale(source);
  return { labels: preserveSource ? { [locale]: source } : labels,
    presentation: { kind: "object-determiner", determiner: "restrictive", labels,
      ...(preserveSource ? { source: { locale, text: source } } : {}) } };
}

function actionComplementHasSelectedMeaning(arg: AdviceArgument): boolean {
  return (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme ||
      arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material ||
      arg.role === AdviceArgumentRole.Site || arg.role === AdviceArgumentRole.Amount) &&
    Boolean(arg.conceptId || arg.coding?.code || arg.codings?.length || arg.i18n || arg.quantity);
}
function parsedArgs(...values: Array<AdviceArgument | undefined>): AdviceArgument[] {
  const args: AdviceArgument[] = [];
  for (const value of values) pushArgument(args, value);
  return args;
}
function canonicalTokenRange(parts: readonly Lexeme[], start: number, end: number): string {
  if (start >= end) return "";
  let value = key(parts[start]);
  for (let index = start + 1; index < end; index++) value += " " + key(parts[index]);
  return value;
}


/** Check the actual complete provider Site, with the same articles and
 * lexical aliases, before releasing a shorter registered Site daughter. */
function selectedSiteCanEndAt(
  parts: Lexeme[], start: number, end: number, limit: number, input: string, options?: ParseOptions
): boolean {
  function continuesSite(from: number): boolean {
    if (registeredArgumentEnd(parts, from, limit, input, options, AdviceArgumentRole.Site, end, false) > end) return true;
    let longer = false;
    if (options?.siteCodeMap) registeredBodySitePrefixes(parts, from, limit, input, options.siteCodeMap,
      () => true, stop => { if (stop > end) longer = true; });
    return longer;
  }
  if (!options?.instructionConceptMap && !options?.siteCodeMap) return true;
  if (continuesSite(start)) return false;
  let nominal = start;
  while (nominal < end && EVENT_ARTICLE_TOKENS.has(key(parts[nominal]))) nominal++;
  return nominal === start || nominal === end || !continuesSite(nominal);
}

function codedCompanionEndsAt(
  parts: Lexeme[], argumentStart: number, end: number, limit: number, input: string, options?: ParseOptions
): boolean {
  const builtInStart = Math.max(argumentStart, end - 4);
  for (let start = builtInStart; start < end; start++) {
    const companion = argumentFromParts(parts, start, end, input, undefined, options);
    if (companion?.role === AdviceArgumentRole.Site && companion.coding?.code) return selectedSiteCanEndAt(parts, start, end, limit, input, options);
    // Registered drinks, vehicles and meal/Event nominals close the
    // existing argument before PRN using their own typed lexical evidence.
    if (companion?.conceptId && (companion.role === AdviceArgumentRole.Substance ||
        companion.role === AdviceArgumentRole.Material || companion.role === AdviceArgumentRole.MealState)) return true;
    const event = eventTimingExpressionAt(parts, start);
    if (event && start + event.length === end) return true;
  }
  // A registered Site supplies its exact extent, without guessing how
  // many lexemes its source uses.
  return registeredBodySiteSuffix(parts, argumentStart, end, input, options?.siteCodeMap, start => {
    if (start >= builtInStart) return false;
    const site = argumentFromParts(parts, start, end, input, undefined, options);
    return site?.role === AdviceArgumentRole.Site && !!site.coding?.code && selectedSiteCanEndAt(parts, start, end, limit, input, options);
  });
}

function doseHeadCoversPrefix(
  c: Pick<ActionArgumentParseContext, "parts" | "argumentStart" | "offset" | "amount">,
  endExclusive: number, preceding?: AdviceArgument
): boolean {
  const span = c.amount?.span;
  const { parts, argumentStart, offset } = c;
  if (!span || endExclusive <= argumentStart) return false;
  const end = offset + parts[endExclusive - 1].sourceEnd;
  if (span.end !== end) {
    const prefixSpan = preceding?.span;
    const prefixStart = prefixSpan &&
      partIndexForAbsoluteSourceStart(parts, prefixSpan.start, offset);
    if (!prefixSpan || prefixSpan.end !== end || prefixStart === undefined ||
        prefixStart <= argumentStart || offset + parts[prefixStart - 1].sourceEnd !== span.end) return false;
  }
  const start = OCCURRENCE_COUNT_MODIFIERS.has(key(parts[argumentStart])) ? argumentStart + 1 : argumentStart;
  return span.start === offset + parts[start].sourceStart;
}

function firstAdministrationAnchorAt(
  parts: Lexeme[], start: number, endExclusive: number, options?: ParseOptions
): { end: number; definition: MedicationInstructionConceptDefinition } | undefined {
  const last = Math.min(endExclusive, start + medicationInstructionConceptSpanLimit(key(parts[start]), options));
  for (let end = last; end > start; end--) {
    const definition = resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, end), options);
    if (!definition) continue;
    if (definition.role !== AdviceArgumentRole.Time || definition.code !== "after-first-administration") return undefined;
    return { end, definition };
  }
  return undefined;
}

/** Bind the selected measurement to its adjacent, registered Time anchor.
 * Any following complement starts outside that Time's source span. */
function measuredFirstDoseArgument(
  c: Pick<ActionArgumentParseContext, "parts" | "argumentStart" | "segmentEnd" | "input" |
    "offset" | "options" | "duration" | "amount">,
  preceding?: AdviceArgument
): AdviceArgument | undefined {
  const { parts, argumentStart, segmentEnd, input, offset, options, duration } = c;
  if (!duration?.span || !duration.quantity || duration.relation || !c.amount?.span) return undefined;
  const durationStart = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
  if (durationStart === undefined || durationStart <= argumentStart ||
      relationHasGrammarFeature(actionArgumentRelation(key(parts[durationStart])), "includeDuration") ||
      relationHasGrammarFeature(actionArgumentRelation(key(parts[durationStart])), "durationComplement")) return undefined;
  const endsBeforeAnchor = doseHeadCoversPrefix(c, durationStart, preceding);
  const anchorStart = endsBeforeAnchor
    ? partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset)
    : partIndexAfterAbsoluteSourceEnd(parts, preceding?.span?.end ?? c.amount.span.end, offset);
  if (anchorStart === undefined || anchorStart >= segmentEnd ||
      !endsBeforeAnchor && (anchorStart >= durationStart || !doseHeadCoversPrefix(c, anchorStart, preceding))) return undefined;
  const anchor = firstAdministrationAnchorAt(parts, anchorStart,
    endsBeforeAnchor ? segmentEnd : durationStart, options);
  if (!anchor || !endsBeforeAnchor && anchor.end !== durationStart) return undefined;
  const start = endsBeforeAnchor ? durationStart : anchorStart;
  const end = endsBeforeAnchor ? anchor.end : partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset);
  if (end === undefined) return undefined;
  const time = argumentFromConceptDefinition(anchor.definition, sourceFor(parts, start, end, input));
  time.span = rangeFor(parts, start, end, offset);
  time.quantity = duration.quantity;
  return time;
}

/** Reuse the same bounded quantity/Time proof while selecting the action end.
 * The completed daughter is handed to the argument owner below. */
function measuredFirstDoseArgumentFromParts(
  parts: Lexeme[], argumentStart: number, segmentEnd: number, input: string,
  offset: number, options?: ParseOptions, selectedDuration?: AdviceArgument
): AdviceArgument | undefined {
  const duration = selectedDuration ?? parseAnyDurationArgument(parts, argumentStart, segmentEnd, input, offset);
  if (!duration) return undefined;
  const amount = parseQuantityArgument(parts, argumentStart, segmentEnd, input, offset, options);
  return measuredFirstDoseArgument({ parts, argumentStart, segmentEnd, input, offset, options, duration, amount });
}

function directionQualifier(c: ActionArgumentParseContext, text: string) {
  const sourceProvider = getInstructionActionLocaleAdapter(inferMedicationLocale(text));
  const inferred = sourceProvider.directionQualifier?.(text);
  if (inferred) return inferred;
  const configured = c.options?.locale ? getInstructionActionLocaleAdapter(c.options.locale) : undefined;
  return configured !== sourceProvider ? configured?.directionQualifier?.(text) : undefined;
}

/** A purpose lead can introduce a reason after a selected adjunct.
 * A headed temporal measure has its own FOR and stays intact. */
export function repeatPurposeAt(parts: readonly Lexeme[], index: number): boolean {
  if (index + 1 >= parts.length) return false;
  const lead = key(parts[index]);
  return PRN_STANDALONE_REASON_LEADS.has(lead) && relationHasSemanticClass(actionArgumentRelation(lead), "purpose") &&
    !durationNominalAt(parts, index);
}

/** A delimiter before a lexical indication belongs to the adjunct.
 * Keep a purpose distinct from a course with the same governor. */
function delimitedRepeatIndication(parts: readonly Lexeme[], end: number): boolean {
  return end + 1 < parts.length && key(parts[end]) === "," &&
    (repeatPurposeAt(parts, end + 1) || isExplicitPrnClauseLead(parts, end + 1));
}

/** A following course can close immediately before an explicit
 * indication. Its duration is part of the timed Repeat, while the
 * indication remains an independently selected daughter. */
function indicatedRepeatTimeEnd(parts: Lexeme[], end: number): number | undefined {
  if (isExplicitPrnClauseLead(parts, end) && !PRN_STANDALONE_REASON_LEADS.has(key(parts[end]))) return end;
  const duration = durationNominalAt(parts, end);
  if (!duration?.synsem.head.schedule?.duration) return;
  const next = duration.span.end;
  if (repeatPurposeAt(parts, next) ||
      isExplicitPrnClauseLead(parts, next) && !PRN_STANDALONE_REASON_LEADS.has(key(parts[next]))) return next;
}

/** One governed complement can restrict a count or cadence. Select
 * the whole temporal or material nominal, preserving its own relation.
 * A following cadence or another predicate is a separate constituent. */
function repeatTimingComplement(
  parts: Lexeme[], start: number, limit: number, input: string, options?: ParseOptions, terminal = false
): { end: number; args: AdviceArgument[] } | undefined {
  const relation = actionArgumentRelation(key(parts[start]));
  if (relation !== AdviceRelation.With && !relationHasGrammarFeature(relation, "timeComplement")) return;
  const first = start + 1;
  const registered = registeredArgumentEnd(parts, first, limit, input, options, AdviceArgumentRole.Object);
  let end = registered;
  while (end < limit) {
    const lower = key(parts[end]);
    if (isExplicitPrnClauseLead(parts, end) || isAdviceConditionCue(lower) || delimitedRepeatIndication(parts, end) ||
        actionArgumentRelation(lower) || DURATION_LEAD_TOKENS.has(lower)) break;
    if (ACTION_SEQUENCE_MARKERS.has(lower) || /^[,;:.!?]$/u.test(lower) ||
        resolveMedicationInstructionAction(lower, options) ||
        closedCadenceNominalEnd({ tokens: parts, options, limit }, end) !== undefined) return;
    end++;
  }
  if (end === first || !terminal && end === limit || ACTION_COORDINATION_CONNECTORS.has(key(parts[first])) ||
      ACTION_COORDINATION_CONNECTORS.has(key(parts[end - 1]))) return;
  if (registered !== end) {
    // A governed Event is a nominal argument of Repeat. Select its
    // complete registered meaning as for a chart-attached Event.
    const times = timeArgumentsFromParts(parts, first, end, input, 0, relation, end, options, true, true);
    if (times?.length && times.every(isIndicatedRepeatEvent)) return { end, args: times };
  }
  if (relation !== AdviceRelation.With) return;
  const material = nominalAccompanimentArgument(parts, first, end, input, 0, relation, options, undefined, true);
  if (material && repeatAccompaniment(material))
    return { end, args: [material] };
}

/** A selected date can qualify an indicated Repeat without supplying
 * a cadence. Keep the complete declared range, including its lead. */
function repeatDateAt(parts: Lexeme[], start: number, limit: number,
  date: MedicationDateListMatch | undefined, input: string, options?: ParseOptions, clock = false) {
  if (date) {
    if (date.eventChoice && date.eventChoice.start !== date.start) return;
    const end = partIndexAfterAbsoluteSourceEnd(parts, date.eventChoice?.end ?? date.end, 0, start);
    if (!end || end > limit || end === limit && !date.unresolved && !clock) return;
    // The same lead can govern a registered Object. Its complete
    // name takes priority over date morphology inside that name.
    if (date.explicitLead && options?.instructionConceptMap &&
        registeredArgumentEnd(parts, start + 1, limit, input, options, AdviceArgumentRole.Object) >= end) return;
    const text = sourceFor(parts, start, end, input), span = rangeFor(parts, start, end, 0);
    // The lead licenses a temporal complement even when no calendar
    // value can be resolved. Preserve only the authored restriction.
    // An alternative is one local temporal qualification, never a
    // positive list of all possible dates or just its first member.
    if (date.unresolved || date.eventChoice) {
      if (!date.explicitLead) return;
      const arg: AdviceArgument = { role: AdviceArgumentRole.Time, authoredPhrase: true, text, span };
      return { end, arg };
    }
    const schedule = calendarDateSchedule(date);
    return schedule && { end, arg: onsetArgument(schedule, span, text) };
  }
  const period = treatmentRelativePeriodStartAt(parts, start);
  if (!period || period.tokenEnd >= limit) return;
  const end = period.tokenEnd;
  return { end, arg: onsetArgument({
    phaseStartReference: "treatment-day-start", treatmentStartOffsetDays: period.offsetDays
  }, rangeFor(parts, start, end, 0), sourceFor(parts, start, end, input)) };
}

/** The selected duration and its argument must cover the same
 * phrase. An offset and a course have different governors. */
function completeCourseArgument(parts: Lexeme[], start: number, end: number, input: string, offset = 0): AdviceArgument | undefined {
  const duration = durationArgumentAt(parts, start, end, input, offset);
  if (!duration || duration.span?.start !== offset + parts[start].sourceStart ||
      duration.span.end !== offset + parts[end - 1].sourceEnd) return;
  duration.relation = actionArgumentRelation(key(parts[start]));
  if (repeatCourse(duration)) return duration;
}

/** An elapsed reference locates one follow-up. Its duration is
 * never a recurrence, even beside a marked occurrence count. */
function repeatOffsetAt(parts: Lexeme[], start: number, limit: number, input: string) {
  if (start + 1 >= limit) return;
  const relation = resolveActionRelationSurface(key(parts[start]), ["temporal"]);
  if (relation !== AdviceRelation.After && relation !== AdviceRelation.In) return;
  const duration = durationArgumentAt(parts, start + 1, limit, input, 0);
  if (!duration?.span || !duration.quantity?.unit) return;
  const end = partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, 0, start + 1);
  if (end && end <= limit) return { end, argument: { ...duration, relation } };
}

/** A complete governed position can flank a period ceiling.
 * Resolve the position independently so that the maximum's numerator
 * cannot extend a clock, event or activity nominal. */
function repeatPositionLimit(
  parts: Lexeme[], start: number, limit: number, input: string, options?: ParseOptions
) {
  const context = { tokens: parts, options, limit };
  const initial = MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[start]))
    ? maximumConstituentAt(context, start) : undefined;
  const edge = initial ? start + initial.tokens.length : start;
  const from = initial && edge < limit && key(parts[edge]) === "," ? edge + 1 : edge;
  if (from >= limit) return;
  const offset = eventOffsetQuantityAt(context, from);
  const at = offset?.next ?? from;
  if (at + 1 >= limit) return;
  const relation = actionArgumentRelation(key(parts[at]));
  const clock = !offset && CLOCK_LEAD_TOKENS.has(key(parts[at])) ? referenceClocksAt(parts, at, input, 0, options) : undefined;
  const event = !clock && relationHasGrammarFeature(relation, "timeComplement")
    ? measuredActionEventEnd(parts, at + 1, relation) : undefined;
  const activity = !clock && !event && semanticActivityWindowAt(context, at, true);
  const stop = clock?.extent ?? event ?? (activity ? at + activity.tokens.length : undefined);
  if (!stop || stop > limit) return;
  const pos = initial ? start : stop < limit && key(parts[stop]) === "," ? stop + 1 : stop;
  if (pos >= limit || !MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[pos]))) return;
  const cap = initial ?? maximumConstituentAt(context, pos);
  if (cap?.kind !== "occurrence" || cap.headStart !== pos || !cap.period || !("period" in cap.period)) return;
  const until = pos + cap.tokens.length, end = initial ? stop : until;
  if (end > limit || options?.instructionConceptMap && (
      registeredArgumentEnd(parts, start, limit, input, options, AdviceArgumentRole.Object) > start ||
      registeredArgumentEnd(parts, at + 1, limit, input, options, AdviceArgumentRole.Object) > stop)) return;
  const args: AdviceArgument[] = [{ role: AdviceArgumentRole.Time, authoredPhrase: true,
    text: sourceFor(parts, pos, until, input), span: rangeFor(parts, pos, until, 0) }];
  const point = clock?.args ?? timeArgumentsFromParts(parts, at + 1, stop, input, 0, relation, stop, options, true, true);
  if (!point?.length || !point.every(isIndicatedRepeatEvent)) return;
  if (offset) {
    const duration = durationArgumentAt(parts, from, at, input, 0);
    if (!duration?.span || duration.span.end !== parts[at - 1].sourceEnd || !duration.quantity) return;
    // An offset on an Event belongs to the selected Time. A measured
    // Activity has separate Duration and Activity arguments.
    if (activity) args.push({ ...duration, relation });
    else if (point.length === 1 && point[0].role === AdviceArgumentRole.Time && !point[0].quantity) {
      args.push({ ...point[0], quantity: duration.quantity, text: sourceFor(parts, from, stop, input),
        span: rangeFor(parts, from, stop, 0) });
      return { start, end, args, activity: false };
    } else return;
  }
  for (const arg of point) args.push(arg);
  return { start, end, args, activity: !!activity };
}

/** A count or course can bound a cadence in either order. A marked
 * count can also quantify an elapsed follow-up. Such a point never
 * supplies an interval for each of the additional occurrences. */
function boundedRepeatTiming(
  parts: Lexeme[], start: number, limit: number, input: string, options: ParseOptions | undefined,
  initial: ReturnType<typeof cadenceBoundaryNominalAt>, local: boolean, independentDose: boolean
): { start: number; end: number; args: AdviceArgument[] } | undefined {
  const context = { tokens: parts, options, limit };
  const cadenceFirst = initial?.schedule.period !== undefined;
  const firstOffset = cadenceFirst ? undefined : repeatOffsetAt(parts, start, limit, input);
  const edge = cadenceFirst ? initial.end : firstOffset?.end ?? start;
  const at = (firstOffset || cadenceFirst) && edge + 1 < limit && key(parts[edge]) === "," &&
    MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[edge + 1])) ? edge + 1 : edge;
  if (at >= limit) return;
  const count = markedCountNominalAt(context, at, true);
  const cap = !count && MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[at]))
    ? maximumConstituentAt(context, at) : undefined;
  // A completed trailing maximum retains its independent scope.
  // Before a further directive or indication the elapsed action
  // must close with its own limit before taking that continuation.
  if (firstOffset && !count) {
    if (cap?.kind !== "occurrence") return;
    const end = at + cap.tokens.length;
    // An IN duration can itself be the maximum's denominator.
    // A following generic count on an unmeasured event instead
    // closes over that event, leaving its relative point intact.
    const independent = firstOffset.argument.relation !== AdviceRelation.In ||
      cap.occurrenceScope === "medication" || independentDose;
    if (independent && end === limit &&
        (end === parts.length || sequenceConnectorEnd(parts, end) === undefined)) return;
  }
  // The period selected by a maximum belongs to the entire
  // restriction. It supplies neither the next dose's onset nor a
  // recurrence. Keep the same full Time as the constraint daughter.
  const window = cap?.kind === "occurrence" && cap.headStart === at && cap.period && "period" in cap.period;
  // A trailing cardinal with an occurrence noun may stand alone.
  // In initial position it can form a frequency with the interval.
  const trailing = !count && !cap && cadenceFirst && at + 1 < limit && FREQUENCY_TIMES_WORDS.has(key(parts[at + 1]))
    ? cadenceBoundaryNominalAt(context, at, true) : undefined;
  const value = count?.value ?? trailing?.schedule.count ?? (cap?.kind === "occurrence" && !cap.period ? cap.count : undefined);
  const unresolved = window || count?.unresolvedRange;
  const course = !value && !unresolved && !cap && DURATION_LEAD_TOKENS.has(key(parts[at]))
    ? durationNominalAt(parts, at, limit) : undefined;
  const after = course?.span.end ?? count?.end ?? trailing?.end ?? (cap && at + cap.tokens.length);
  if (!after || !value && !course && !unresolved) return;
  // A complete cadence after an unmarked numeral selects the
  // interval independently. A course or limit cannot reclassify
  // that direct nominal as the frequency of the same interval.
  if (cadenceFirst && initial.end > start + 1 && repeatNumeral(parts, start, start + 1, options) &&
      closedCadenceNominalEnd(context, start + 1) === initial.end) return;
  const nextStart = (window || course) && after + 1 < limit && key(parts[after]) === "," ? after + 1 : after;
  // A duration and a rate ceiling constrain the same event in
  // either order. Neither supplies the time between occurrences.
  if (!cadenceFirst && (window || course) && nextStart < limit) {
    const later = course && MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[nextStart]))
      ? maximumConstituentAt(context, nextStart) : undefined;
    const courseSign = course ?? (DURATION_LEAD_TOKENS.has(key(parts[nextStart]))
      ? durationNominalAt(parts, nextStart, limit) : undefined);
    if (courseSign && (window || later?.kind === "occurrence" && later.headStart === nextStart &&
        later.period && "period" in later.period) &&
        registeredArgumentEnd(parts, start, limit, input, options, AdviceArgumentRole.Object) === start) {
      const duration = completeCourseArgument(parts, courseSign.span.start, courseSign.span.end, input);
      if (duration) {
        const from = later ? nextStart : at, stop = later ? nextStart + later.tokens.length : after;
        const args: AdviceArgument[] = [{ role: AdviceArgumentRole.Time, authoredPhrase: true,
          text: sourceFor(parts, from, stop, input), span: rangeFor(parts, from, stop, 0) }];
        if (firstOffset) args.push(firstOffset.argument);
        args.push(duration);
        return { start, end: Math.max(courseSign.span.end, stop), args };
      }
    }
  }
  const interval = cadenceFirst ? initial : firstOffset ? undefined : cadenceBoundaryNominalAt(context, nextStart);
  if (interval && (interval.unresolved || interval.eventStart !== undefined || interval.schedule.when?.length)) return;
  const offset = firstOffset ?? (!window && !interval && (count || cap) ? repeatOffsetAt(parts, after, limit, input) : undefined);
  if (!interval && !offset && !unresolved) return;
  const end = cadenceFirst || firstOffset ? after : interval?.end ?? offset?.end ?? after;
  // An unmeasured procedure can contrast with a repeat on the same
  // action graph. A separately measured alternative needs its own
  // administration, even when its lexical head is also procedural.
  const connector = end + 1 < limit ? coordinationConnectorKind(key(parts[end])) : "unknown";
  const next = connector !== "unknown" ? actionMatchAt(parts, end + 1, options) : undefined;
  // An explicit interval can still schedule a dose with a maximum
  // per period. Without the interval that maximum is only a limit.
  const selected = window && !interval || delimitedRepeatIndication(parts, end) || (end === limit ? local || count?.unresolvedRange || offset : end < limit &&
    (repeatPurposeAt(parts, end) || isAdviceConditionCue(key(parts[end])) || isExplicitPrnClauseLead(parts, end) ||
      next && (unresolved || offset || local || value && connector === "disjunction" && next.definition.procedural && !next.definition.definesDose &&
        !medicationAmountAt(context, end + 1 + next.length))));
  if (!selected || registeredArgumentEnd(parts, start, limit, input, options, AdviceArgumentRole.Object) > start) return;
  const from = cadenceFirst ? start : nextStart;
  const time = interval && cadenceTimeArgument(interval.schedule, rangeFor(parts, from, interval.end, 0),
    sourceFor(parts, from, interval.end, input));
  if (time && !isCadenceArgument(time)) return;
  // A range or a window still restricts this event. Neither
  // licenses a count or maximum on a different scheduled Dose.
  if (unresolved) {
    const bound: AdviceArgument = { role: AdviceArgumentRole.Time, authoredPhrase: true,
      text: sourceFor(parts, at, after, input), span: rangeFor(parts, at, after, 0) };
    return { start, end, args: offset ? [bound, offset.argument] : time ? [time, bound] : [bound] };
  }
  if (!value) {
    if (!time) return;
    const duration = completeCourseArgument(parts, at, after, input);
    return duration && { start, end, args: [time, duration] };
  }
  const unit = key(parts[after - 1]);
  const kind = cap ? "maximum" : count?.additional ? "additional" :
    OCCURRENCE_COUNT_WORDS.has(unit) && !FREQUENCY_TIMES_WORDS.has(unit) ? "bounded" : undefined;
  const i18n = occurrenceCountLabels(value, kind);
  const bound: AdviceArgument = {
    role: AdviceArgumentRole.Time, text: sourceFor(parts, at, after, input),
    span: rangeFor(parts, at, after, 0), authoredPhrase: true, i18n, normalized: i18n.en,
    quantity: cap ? { value, comparator: "<=" } : { value }
  };
  if (offset) return { start, end, args: [bound, offset.argument] };
  if (time) return { start, end, args: [time, bound] };
}

/** A count or interval may select a local point, course or governed Event.
 * A directly selected cadence keeps its terminal complement without needing
 * a following indication. Both use the same constituent constructors. */
function qualifiedRecurrenceTiming(
  parts: Lexeme[], start: number, limit: number, input: string, localBound: boolean, measured: boolean, bare: boolean,
  dates?: ReadonlyMap<number, MedicationDateListMatch>, options?: ParseOptions,
  directCadence?: NonNullable<ReturnType<typeof cadenceBoundaryNominalAt>>
): { start: number; end: number; args: AdviceArgument[] } | undefined {
  const date = repeatDateAt(parts, start, limit, dates?.get(parts[start].sourceStart), input, options);
  const at = date?.end ?? start;
  const nominal = directCadence ?? cadenceBoundaryNominalAt({ tokens: parts, options, limit }, at, true);
  if (!date) {
    const pair = boundedRepeatTiming(parts, start, limit, input, options, nominal, localBound, measured);
    if (pair) return pair;
  }
  if (nominal && (nominal.end > limit || nominal.end === limit && !nominal.schedule.count ||
      nominal.unresolved || nominal.eventStart !== undefined || nominal.schedule.when?.length)) return;
  const stop = nominal?.end ?? at, value = nominal?.schedule.count;
  let end = stop, course: AdviceArgument | undefined, adjuncts: AdviceArgument[] | undefined;
  let calendar = date?.arg;
  // A governed clock and its calendar restriction form one event
  // in either order. The date must begin exactly at the clock edge.
  // Keep alternative clocks together with their original connector.
  if ((dates?.size || directCadence) && end < limit && CLOCK_LEAD_TOKENS.has(key(parts[end]))) {
    const clocks = referenceClocksAt(parts, end, input, 0, options);
    if (clocks && clocks.extent <= limit) {
      const next = !calendar && clocks.extent < limit ? dates?.get(parts[clocks.extent].sourceStart) : undefined;
      if (next?.explicitLead) {
        const retained = repeatDateAt(parts, clocks.extent, limit, next, input, options, true);
        if (!retained) return;
        calendar = retained.arg;
        end = retained.end;
      } else if (calendar || directCadence) {
        end = clocks.extent;
      }
      if (calendar || directCadence) adjuncts = clocks.args;
    }
  }
  if (!calendar && !nominal) {
    const point = repeatTimingComplement(parts, at, limit, input, options);
    // An offset immediately before a point belongs to that Event.
    // An ordinary direct nominal already selects its own local point.
    if (point && (delimitedRepeatIndication(parts, point.end) || bare &&
        (repeatPurposeAt(parts, point.end) || isExplicitPrnClauseLead(parts, point.end))) &&
        point.args.every(isIndicatedRepeatEvent) &&
        registeredArgumentEnd(parts, at, limit, input, options, AdviceArgumentRole.Object) === at)
      return { start, end: point.end, args: point.args };
    return;
  }
  const datedClock = !!adjuncts;
  while (end < limit) {
    // A recognized but unresolved calendar after a cadence has no
    // executable reading. Its restriction binds the same action.
    if (!calendar && dates) {
      const candidate = dates.get(parts[end].sourceStart);
      if (candidate?.explicitLead && (candidate.unresolved || candidate.eventChoice)) {
        const retained = repeatDateAt(parts, end, limit, candidate, input, options);
        if (!retained) return;
        calendar = retained.arg;
        end = retained.end;
        continue;
      }
    }
    const duration = !course && durationNominalAt(parts, end, limit);
    if (duration) {
      const next = duration.span.end;
      course = completeCourseArgument(parts, end, next, input);
      if (!course) return;
      end = next;
      continue;
    }
    if (delimitedRepeatIndication(parts, end) || repeatPurposeAt(parts, end) || isAdviceConditionCue(key(parts[end])) ||
        isExplicitPrnClauseLead(parts, end) && (!PRN_STANDALONE_REASON_LEADS.has(key(parts[end])) ||
          actionArgumentRelation(key(parts[end])) === AdviceRelation.When)) break;
    const complement = !adjuncts && repeatTimingComplement(parts, end, limit, input, options, !!directCadence);
    // A later unknown modifier cannot release an unresolved date
    // to the preceding dose. Leave that modifier independently open.
    if (!complement && calendar && !calendar.normalized) break;
    if (!complement) return;
    adjuncts = complement.args;
    end = complement.end;
  }
  // A period-free count, an unresolved date or a local dated
  // point without recurrence cannot alone license a new regimen.
  // Leave a complete unguarded cadence to scheduled composition.
  const indicated = delimitedRepeatIndication(parts, end);
  const local = directCadence || value || calendar && !calendar.normalized || datedClock && !nominal || indicated;
  if (end >= limit && !local || !value && !adjuncts && !calendar && !indicated ||
      registeredArgumentEnd(parts, start, limit, input, options, AdviceArgumentRole.Object) > start) return;
  const args: AdviceArgument[] = [];
  if (nominal) {
    const text = sourceFor(parts, at, stop, input), span = rangeFor(parts, at, stop, 0);
    if (value) {
      const i18n = occurrenceCountLabels(value);
      args.push({ role: AdviceArgumentRole.Time, authoredPhrase: true, normalized: i18n.en, i18n,
        text, span, quantity: { value } });
    } else {
      const cadence = cadenceTimeArgument(nominal.schedule, span, text);
      if (!isCadenceArgument(cadence)) return;
      args.push(cadence);
    }
  }
  if (calendar) args.push(calendar);
  // The course bounds the whole event. Keep its source position even
  // when the governor follows the duration in the authored instruction.
  if (adjuncts) args.push(...adjuncts);
  if (course) args.push(course);
  return { start, end, args };
}

/** A quantifier selects a complete Event nominal. A longer, unregistered
 * suffix cannot license splitting a measured reference at a familiar word. */
function recurringEventTime(
  parts: Lexeme[], start: number, end: number, input: string, offset: number, options?: ParseOptions,
  repeat = false
): AdviceArgument[] | undefined {
  const selected = recurringEventAt(parts, start, end, input, offset, options, repeat);
  return selected?.end === end ? selected.args : undefined;
}

/** Wording for an already selected recurring weekday or list. */
export function recurringWeekdayLabels(days: readonly string[], choice?: Record<string, string>) {
  return recurringNominalLabels(choice ?? weekdayListLabels(days));
}

function recurringNominalLabels(names: Record<string, string>) {
  return composeLocalizedRecords([names], ([name], locale) => {
    const every = registeredTimeArgument("recurrence-interval", locale);
    return every && joinLocalizedTokens(locale, [every, name]);
  });
}

/** A distributive weekday selects a calendar argument of Repeat.
 * Its complete span includes the quantifier just as a daypart does. */
function recurringWeekdayAt(
  parts: Lexeme[], start: number, end: number, input: string, offset: number, options?: ParseOptions
): { end: number; args: AdviceArgument[] } | undefined {
  const days = weekdayNominalAt({ tokens: parts, options, limit: end }, start);
  if (!days) return;
  const boundary = days.end;
  const clocks = boundary < end && CLOCK_LEAD_TOKENS.has(key(parts[boundary]))
    ? referenceClocksAt(parts, boundary, input, offset, options) : undefined;
  if (clocks && (clocks.extent > end || clocks.alternative || clocks.args.some(value => !value.normalized))) return;
  const extent = clocks?.extent ?? boundary;
  if (options?.instructionConceptMap) {
    if (resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, extent), options) ||
        resolveMedicationInstructionConcept(sourceFor(parts, start, boundary, input), options) ||
        start + 1 < boundary && resolveMedicationInstructionConcept(canonicalTokenRange(parts, start + 1, boundary), options)) return;
    for (let i = start; i < boundary; i++) {
      const word = key(parts[i]);
      if (resolveMedicationInstructionConcept(word, options) !== resolveMedicationInstructionConcept(word)) return;
    }
  }
  let names: Record<string, string> | undefined;
  let components: AdviceArgument["components"];
  if (days.alternative) {
    const members = argumentCoordinationMembers(parts, start, boundary);
    if (members.length !== days.dayOfWeek.length) return;
    components = [];
    const connectors: string[] = [];
    for (let i = 0; i < members.length; i++) {
      const member = members[i];
      // One selected weekday per alternative. A mixed range or a
      // deduplicated list cannot stand in for the actual operands.
      const day = weekdayNominalAt({ tokens: parts, options, limit: member.end }, member.start);
      if (day?.end !== member.end || day.dayOfWeek.length !== 1 || day.dayOfWeek[0] !== days.dayOfWeek[i]) return;
      if (i) {
        if (coordinationConnectorKind(member.connector) !== "disjunction") return;
        connectors.push(member.connector);
        components.push({ role: "qualifier", text: member.connector });
      }
      components.push({ role: "head", text: days.dayOfWeek[i] });
    }
    const choice = weekdayChoiceLabels(days.dayOfWeek.map(day => [day]), connectors);
    if (!choice) return;
    names = choice;
  }
  const labels = recurringWeekdayLabels(days.dayOfWeek, names);
  const text = trimSemanticText(sourceFor(parts, start, boundary, input));
  const time: AdviceArgument = { role: AdviceArgumentRole.Time, text, relation: AdviceRelation.On,
    span: rangeFor(parts, start, boundary, offset), normalized: days.dayOfWeek.length === 1 ? days.dayOfWeek[0] : labels?.en,
    authoredPhrase: true, ...(labels ? { i18n: labels } : {}), ...(components ? { components } : {}) };
  return { end: extent, args: clocks ? [time, ...clocks.args] : [time] };
}

/** A recurring head selects a complete authored position. A caller may
 * define a multiword position, or replace a stock word with a non-Time
 * nominal; neither case can be decided by the stock daypart table. */
function recurringPositionAt(parts: Lexeme[], start: number, end: number, input: string, options?: ParseOptions) {
  if (start >= end) return;
  if (options?.instructionConceptMap) {
    const stop = registeredArgumentEnd(parts, start, end, input, options, undefined, start, true);
    if (stop > start) {
      const text = sourceFor(parts, start, stop, input);
      const definition = configuredInstructionConcept(text, options) ??
        configuredInstructionConcept(canonicalTokenRange(parts, start, stop), options);
      if (definition) {
        if (definition.role !== AdviceArgumentRole.Time || !definition.eventTiming) return;
        return { length: stop - start, timing: definition.eventTiming, definition,
          labels: recurringNominalLabels({ en: definition.display, ...definition.i18n }) };
      }
    }
  }
  const event = eventTimingExpressionAt(parts, start);
  if (!event || start + event.length > end) return;
  // The stock recurring phrase names an EventTiming. A coding for the
  // embedded daypart alone does not describe the quantified phrase.
  return { length: event.length, timing: event.timing, definition: undefined,
    labels: recurringEventLabels(event.timing) };
}

/** A local Repeat can govern a homogeneous coordination under one
 * quantifier. Retain the actual connective on that single Time, since
 * promoting its daughters would license independent administrations. */
function recurringEventAt(
  parts: Lexeme[], start: number, end: number, input: string, offset: number, options?: ParseOptions,
  repeat = false
): { end: number; args: AdviceArgument[] } | undefined {
  if (repeat && weeklyWeekdayFromSurface(key(parts[start]))) return recurringWeekdayAt(parts, start, end, input, offset, options);
  if (!EVERY_INTERVAL_TOKENS.has(key(parts[start])) || start + 1 >= end) return;
  const event = recurringPositionAt(parts, start + 1, end, input, options);
  if (!event && repeat) return recurringWeekdayAt(parts, start, end, input, offset, options);
  if (!event || event.timing === EventTiming.Immediate) return;
  let boundary = start + 1 + event.length;
  let labels = event.labels;
  let components: AdviceArgument["components"];
  if (repeat && boundary < end && ACTION_COORDINATION_CONNECTORS.has(key(parts[boundary]))) {
    const kind = coordinationConnectorKind(key(parts[boundary]));
    if (kind === "unknown") return;
    components = [{ role: "head", text: event.timing }];
    const records = [labels];
    while (boundary < end && coordinationConnectorKind(key(parts[boundary])) === kind) {
      const connector = key(parts[boundary]), next = boundary + 1;
      const daughter = eventTimingExpressionAt(parts, next);
      if (!daughter || daughter.timing === EventTiming.Immediate) return;
      boundary = next + daughter.length;
      if (options?.instructionConceptMap) {
        const word = canonicalTokenRange(parts, next, boundary);
        if (resolveMedicationInstructionConcept(word, options) !== resolveMedicationInstructionConcept(word)) return;
      }
      components.push({ role: "qualifier", text: connector }, { role: "head", text: daughter.timing });
      records.push({ en: connector, ...ACTION_COORDINATION_CONNECTOR_I18N[connector] }, recurringEventLabels(daughter.timing));
    }
    labels = composeLocalizedRecords(records, (values, locale) => joinLocalizedTokens(locale, values));
  }
  if (boundary > end) return;
  const clocks = boundary < end && CLOCK_LEAD_TOKENS.has(key(parts[boundary]))
    ? referenceClocksAt(parts, boundary, input, offset, options) : undefined;
  if (clocks && (clocks.extent > end || clocks.alternative || clocks.args.some(value => !value.normalized))) return;
  const extent = clocks?.extent ?? boundary;
  if (options?.instructionConceptMap) {
    if (resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, extent), options) ||
        repeat && resolveMedicationInstructionConcept(sourceFor(parts, start, boundary, input), options) ||
        (clocks || components) && (resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, boundary), options) ||
          resolveMedicationInstructionConcept(canonicalTokenRange(parts, start + 1, extent), options) ||
          resolveMedicationInstructionConcept(sourceFor(parts, start + 1, extent, input), options))) return;
  }
  const text = trimSemanticText(sourceFor(parts, start, boundary, input));
  const nominal = !components && event.definition ? argumentFromConceptDefinition(event.definition, text) : undefined;
  const time: AdviceArgument = { ...nominal, role: AdviceArgumentRole.Time, text,
    span: rangeFor(parts, start, boundary, offset), normalized: components ? labels?.en ?? text : event.timing,
    authoredPhrase: true, ...(labels ? { i18n: labels } : {}), ...(components ? { components } : {}) };
  return { end: extent, args: clocks ? [time, ...clocks.args] : [time] };
}

/** A complete recurring Event can close the nominal slot before an
 * indication. An unaccounted suffix can still belong to the nominal. */
function indicatedAdministrationEvent(
  parts: Lexeme[], start: number, end: number, input: string, options?: ParseOptions
): boolean {
  if (start >= end || !EVERY_INTERVAL_TOKENS.has(key(parts[start]))) return false;
  const event = recurringEventAt(parts, start, end, input, 0, options, true);
  return !!event && event.end < end && isExplicitPrnClauseLead(parts, event.end);
}

/** Reuse the full quantified complement when deciding whether a
 * dose-defining Repeat still has an unresolved nominal. An overt
 * Manner after that Time is a typed adjunct in its own right. */
export function repeatPositionTail(
  parts: Lexeme[], start: number, end: number, input: string, options?: ParseOptions
): number | undefined {
  const time = recurringEventAt(parts, start, end, input, 0, options, true);
  if (!time || time.end >= end || terminalMannerArgument(parts, time.end, time.end + 1, input, 0, options)) return;
  return time.end;
}

function measuredFirstDoseTime(c: ActionArgumentParseContext): ParsedActionArguments | undefined {
  const { parts, segmentEnd, input, offset, options } = c;
  let time = c.firstAdministrationTime ?? measuredFirstDoseArgument(c);
  let precedingDuration: AdviceArgument | undefined;
  // A separately governed Duration can precede the complete measured Time.
  // Reuse both typed constituents; their source ranges must close directly
  // after this actual Amount, so unowned intervening wording stays unparsed.
  if (!time && c.duration?.span &&
      (relationHasGrammarFeature(c.duration.relation, "includeDuration") ||
       relationHasGrammarFeature(c.duration.relation, "durationComplement"))) {
    const afterDuration = partIndexAfterAbsoluteSourceEnd(parts, c.duration.span.end, offset);
    const following = afterDuration === undefined ? undefined
      : parseAnyDurationArgument(parts, afterDuration, segmentEnd, input, offset);
    if (following) {
      time = measuredFirstDoseArgument({ ...c, duration: following }, c.duration);
      if (time) precedingDuration = c.duration;
    }
  }
  if (!time?.span) return undefined;
  const end = partIndexAfterAbsoluteSourceEnd(parts, time.span.end, offset);
  if (end === undefined) return undefined;
  const tail = semanticArgumentBounds(parts, end, segmentEnd);
  const tailRelation = tail.start < tail.endExclusive ? actionArgumentRelation(key(parts[tail.start])) : undefined;
  const args = precedingDuration ? [time, precedingDuration] : [time];
  const duration = parseAnyDurationArgument(parts, tail.start, tail.endExclusive, input, offset);
  let durationStart: number | undefined;
  if (duration?.span) {
    const start = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
    const relation = start === undefined ? undefined : actionArgumentRelation(key(parts[start]));
    if (relationHasGrammarFeature(relation, "includeDuration") || relationHasGrammarFeature(relation, "durationComplement")) {
      duration.relation = relation;
      durationStart = start;
    }
    pushArgument(args, duration);
  }
  const purposeStart = tailRelation ? tail.start : c.relationTargetEnd;
  const purposeRelation = purposeStart >= tail.start && purposeStart < tail.endExclusive &&
    purposeStart !== durationStart ? actionArgumentRelation(key(parts[purposeStart])) : undefined;
  const hasPurpose = purposeStart + 1 < tail.endExclusive && relationHasSemanticClass(purposeRelation, "purpose");
  const purposeBoundary = hasPurpose && purposeStart === tail.start
    ? relationIndex(parts, purposeStart + 1, tail.endExclusive, options) : undefined;
  // A modifier can flank a duration or end at a separate purpose governor.
  // A duration following purpose opens the same modifier slot when it is
  // the next selected daughter.
  const directionStart = !tailRelation ? tail.start
    : duration?.span && (durationStart === tail.start || purposeBoundary !== undefined && durationStart === purposeBoundary)
      ? partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset) : undefined;
  const directionEnd = !tailRelation
    ? Math.min(durationStart ?? tail.endExclusive, hasPurpose ? purposeStart : tail.endExclusive)
    : tail.endExclusive;
  let purposeBoundarySelected = purposeStart === tail.start;
  if (directionStart !== undefined && directionStart < directionEnd) {
    const text = trimSemanticText(sourceFor(parts, directionStart, directionEnd, input));
    const qualifier = directionQualifier(c, text);
    const span = rangeFor(parts, directionStart, directionEnd, offset);
    const recurring = !qualifier && recurringEventTime(parts, directionStart, directionEnd, input, offset, options);
    if (qualifier || recurring) purposeBoundarySelected = true;
    if (qualifier) pushArgument(args, { role: AdviceArgumentRole.Manner, text, span });
    else if (recurring) for (const argument of recurring) pushArgument(args, argument);
    else if (!tailRelation) {
      const opaque = argumentFromParts(parts, directionStart, directionEnd, input, AdviceArgumentRole.Object, options);
      // A contiguous unresolved nominal can still be part of the anchor.
      // Keep the whole measurement without borrowing the registered prefix.
      if (opaque && !qualifier && unresolvedObjectArgument(opaque) &&
          !input.slice(time.span.end - offset, span.start - offset).trim()) {
        args[0] = {
          role: AdviceArgumentRole.Time, relation: AdviceRelation.After, quantity: time.quantity,
          text: input.slice(time.span.start - offset, span.end - offset),
          span: { start: time.span.start, end: span.end }
        };
        purposeBoundarySelected = true;
      } else if (opaque && !duration) pushArgument(args, { ...opaque, span });
    }
  }
  if (hasPurpose && purposeBoundarySelected) {
    const next = purposeBoundary ?? relationIndex(parts, purposeStart + 1, tail.endExclusive, options);
    const purposeEnd = next >= 0 ? next : tail.endExclusive;
    pushArgument(args, { role: AdviceArgumentRole.Free, relation: purposeRelation,
      text: sourceFor(parts, purposeStart, purposeEnd, input),
      span: rangeFor(parts, purposeStart, purposeEnd, offset) });
  }
  return { args, ownsFrameRelation: true, tailRelationIndex: tailRelation ? tail.start : -1 };
}

/** A method's declared manner can qualify a complete direct object from
 * inside its nominal. Each daughter retains its own authored span. */
function qualifiedInstructionObject(c: ActionArgumentParseContext, start: number, end: number):
  { object?: AdviceArgument; manner: AdviceArgument } | undefined {
  if (start + 1 >= end) return undefined;
  const { parts, input, offset, options, definition, amount } = c;
  // A registered postnominal manner can precede the selected Amount. Neutral
  // dose connectors do not turn that complete head + manner into opaque prose.
  const amountStart = amount?.span?.end === offset + parts[end - 1].sourceEnd
    ? partIndexForAbsoluteSourceStart(parts, amount.span.start, offset) : undefined;
  if (amountStart !== undefined && amountStart > start + 1) {
    let nominalEnd = amountStart;
    while (nominalEnd > start && CONNECTORS.has(key(parts[nominalEnd - 1])) &&
        !ACTION_COORDINATION_CONNECTORS.has(key(parts[nominalEnd - 1]))) nominalEnd--;
    const modifierIndex = nominalEnd - 1;
    const modifier = modifierIndex > start
      ? resolveMedicationInstructionConcept(key(parts[modifierIndex]), options) : undefined;
    const head = modifier?.role === AdviceArgumentRole.Manner &&
      (definition.methodBoundMannerConcepts?.indexOf(modifier.code) ?? -1) >= 0
      ? resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, modifierIndex), options) : undefined;
    if (head && (head.role === AdviceArgumentRole.Object || head.role === AdviceArgumentRole.Theme)) {
      const manner = argumentFromConceptDefinition(modifier!, sourceFor(parts, modifierIndex, nominalEnd, input));
      manner.span = rangeFor(parts, modifierIndex, nominalEnd, offset);
      const genericHead = modifierIndex === start + 1 && MEDICATION_OBJECT_FILLERS.has(key(parts[start])) &&
        head === getMedicationInstructionConcept(head.code);
      if (genericHead) return { manner };
      const object = argumentFromConceptDefinition(head, sourceFor(parts, start, modifierIndex, input));
      object.span = rangeFor(parts, start, modifierIndex, offset);
      return { object, manner };
    }
  }
  const selectedAmount = amount?.span?.start === offset + parts[start].sourceStart &&
    amount.span.end === offset + parts[end - 1].sourceEnd && doseNumberValue(parts[start]) !== undefined;
  if (selectedAmount) start++;
  while (start + 1 < end && EVENT_ARTICLE_TOKENS.has(key(parts[start]))) start++;
  if (start + 1 >= end) return undefined;
  const modifier = resolveMedicationInstructionConcept(key(parts[start]), options);
  if (modifier?.role !== AdviceArgumentRole.Manner ||
      (definition.methodBoundMannerConcepts?.indexOf(modifier.code) ?? -1) < 0) return undefined;
  const headStart = start + 1;
  const headSurface = canonicalTokenRange(parts, headStart, end);
  const head = resolveMedicationInstructionConcept(headSurface, options);
  if (head?.role !== AdviceArgumentRole.Object) return undefined;
  const manner = argumentFromConceptDefinition(modifier, sourceFor(parts, start, headStart, input));
  manner.span = rangeFor(parts, start, headStart, offset);
  // A complete Amount already realizes the selected dosage form. Its
  // modifier is independently meaningful; a second Object repeats the unit.
  if (selectedAmount && amount.quantity?.unit === normalizeUnit(headSurface, options)) return { manner };
  const object = argumentFromConceptDefinition(head, sourceFor(parts, headStart, end, input));
  object.span = rangeFor(parts, headStart, end, offset);
  return { object, manner };
}

function determinedObjectNominal(text: string, actionHead: string, options?: ParseOptions) {
  let language = getInstructionActionLocaleAdapter(inferMedicationLocale(text));
  let qualifier = language.qualifiedObjectNominal?.(text, actionHead);
  if (!qualifier && options?.locale) {
    const configured = getInstructionActionLocaleAdapter(options.locale);
    if (configured !== language) {
      language = configured;
      qualifier = language.qualifiedObjectNominal?.(text, actionHead);
    }
  }
  return { language, qualifier };
}

/** The bounded object valence owns the selected referent and its determiner
 * before the graph or a target language realizes the action. */
function selectDeterminedAdviceObject(
  c: ActionArgumentParseContext, object: AdviceArgument, start: number, end: number,
  productOnly = false
): AdviceArgument {
  const { parts, input, offset, options, actionIndex, argumentStart } = c;
  const actionHead = sourceFor(parts, actionIndex, argumentStart, input);
  const { language, qualifier } = determinedObjectNominal(object.text, actionHead, options);
  if (!qualifier) return object;
  if (qualifier.productReference && qualifier.incorporatedHeadLength) {
    // Some registered administration verbs already contain the medication
    // noun. Only that noun and its selected demonstrative form a reference.
    if (c.polarity !== AdvicePolarity.Negate || c.definition.semanticClass !== "administration" ||
        !unresolvedObjectArgument(object) || object.components || start !== argumentStart) return object;
    const from = parts[start - 1].sourceEnd - qualifier.incorporatedHeadLength;
    const to = parts[semanticArgumentBounds(parts, start, end).endExclusive - 1].sourceEnd;
    const text = input.slice(from, to);
    const labels = medicationConditionLexicalFeatures(language.locale).medicationTargetReferences?.get(text);
    if (!labels || options?.instructionConceptMap && (resolveMedicationInstructionConcept(text, options) ||
        resolveMedicationInstructionConcept(qualifier.head, options) !== resolveMedicationInstructionConcept(qualifier.head)))
      return object;
    return { ...object, text, normalized: text, i18n: labels, span: { start: offset + from, end: offset + to } };
  }
  if (qualifier.productReference) {
    if (!c.definition.applicationVerb || hasAdviceArgumentFacts(object)) return object;
  } else if (productOnly) {
    // A replacement determiner may introduce a registered compound
    // product. Keep its head and qualifier together under the article.
    if (!c.definition.applicationVerb || qualifier.determiner !== "indefinite" ||
        c.polarity === AdvicePolarity.Negate || !language.hasContrastiveNominal?.(object.text) ||
        !PRODUCT_FORM_HINTS[key(parts[end - 1])]?.routeHint) return object;
  }
  const definition = resolveMedicationInstructionConcept(qualifier.head, options);
  if (qualifier.productReference) {
    if (!definition) {
      // A selected determiner can introduce an unknown product name. Keep
      // the exact name as an uncoded Object, never as a guessed material.
      if (c.amount?.quantity) return object;
      return { ...object, normalized: object.text, i18n: { [language.locale]: object.text },
        components: [{ role: "head", text: qualifier.head }], span: rangeFor(parts, start, end, offset) };
    }
    if (definition.role !== AdviceArgumentRole.Material && definition.role !== AdviceArgumentRole.Theme) return object;
    const noun = argumentFromConceptDefinition(definition, qualifier.head);
    if (!hasDeterminerWording(noun.i18n)) return object;
    // The registered head supplies its role, not the identity of the separately selected product.
    const determined: PresentationArgument = { ...object, role: definition.role, normalized: object.text,
      i18n: { [language.locale]: object.text },
      [argumentPresentation]: { kind: "object-determiner", determiner: qualifier.determiner, labels: noun.i18n,
        source: { locale: language.locale, text: object.text }, normalize: true },
      components: [{ role: "head", text: noun.text, coding: noun.coding }],
      span: rangeFor(parts, start, end, offset) };
    return determined;
  }
  const referent = definition?.role === AdviceArgumentRole.Object ||
    definition?.role === AdviceArgumentRole.Site && definition.administrationSiteReference;
  // The declared Site valence can select a registered anatomical head under
  // this same determiner. A complete configured nominal keeps its selection.
  const site = !definition && c.definition.argumentParser === "site-relation" && unresolvedObjectArgument(object)
    ? codingFromSite(qualifier.head, options) : undefined;
  if ((!referent || !definition) && !site || definition && object.conceptId && definition.code !== object.conceptId) return object;

  const headLength = qualifier.incorporatedHeadLength;
  const bounds = semanticArgumentBounds(parts, start, end);
  const from = headLength ? parts[argumentStart - 1].sourceEnd - headLength : parts[bounds.start].sourceStart;
  const to = parts[bounds.endExclusive - 1].sourceEnd;
  const text = input.slice(from, to);
  const selected = site ? { ...site, text } : object.conceptId ? object : argumentFromConceptDefinition(definition!, text);
  // A complete caller nominal already owns its labels, even when it uses
  // the same concept code as the stock head. Default definitions have stable
  // identity; resolving the whole surface distinguishes that supplied nominal
  // from a head-only entry that still needs determiner composition.
  const complete = object.conceptId && options?.instructionConceptMap
    ? resolveMedicationInstructionConcept(text, options) : undefined;
  const suppliedNominal = definition && complete?.role === definition.role &&
    complete.code === object.conceptId && complete !== getMedicationInstructionConcept(complete.code);
  const span = { start: offset + from, end: offset + to };
  if (suppliedNominal) return { ...selected, span };
  const determined: PresentationArgument = { ...selected, span, i18n: { [language.locale]: text },
    [argumentPresentation]: { kind: "object-determiner", determiner: qualifier.determiner, base: selected,
      source: { locale: language.locale, text } } };
  return determined;
}

function terminalMannerArgument(
  parts: Lexeme[], start: number, endExclusive: number, input: string,
  offset: number, options?: ParseOptions, complete = false
): { start: number; argument: AdviceArgument } | undefined {
  // A language may tokenize one clinical manner as several words. Reuse the
  // same bounded lexical daughter before an object or after a selected site.
  const first = complete ? start : Math.max(start, endExclusive - 3);
  for (let index = first; index < (complete ? start + 1 : endExclusive); index += 1) {
    const surface = trimSemanticText(sourceFor(parts, index, endExclusive, input));
    const canonical = parts.slice(index, endExclusive).map(key).join(" ");
    // Only a complete registered form may own a constituent separator.
    // Normalization of a style or modifier cannot extend its left edge.
    const exact = resolveMedicationInstructionConcept(surface, options);
    if (!exact && INSTRUCTION_LEADING_SEPARATORS.has(parts[index].original)) continue;
    const declared = exact ?? resolveMedicationInstructionConcept(canonical, options);
    if (declared?.role === AdviceArgumentRole.Manner)
      return { start: index, argument: { ...argumentFromConceptDefinition(declared, surface),
        span: rangeFor(parts, index, endExclusive, offset) } };
    if (complete && declared) return undefined;
    const style = !declared ? resolveAdviceActionStyleArgument(canonical, surface) ??
      resolveAdviceActionStyleArgument(surface, surface) : undefined;
    if (style?.role === AdviceArgumentRole.Manner)
      return { start: index, argument: { ...style, span: rangeFor(parts, index, endExclusive, offset) } };
    const modifier = resolveAdviceMannerModifier(canonical) ?? resolveAdviceMannerModifier(surface);
    if (modifier) return { start: index, argument: {
      role: AdviceArgumentRole.Manner, text: surface, normalized: modifier.lemma,
      conceptId: modifier.lemma, i18n: { en: modifier.lemma, ...(modifier.i18n ?? {}) },
      span: rangeFor(parts, index, endExclusive, offset)
    } };
  }
  return undefined;
}

function terminalDurationStart(
  duration: AdviceArgument | undefined, parts: Lexeme[], endExclusive: number, offset: number
): number | undefined {
  return duration?.span && !duration.relation && parts[endExclusive - 1]?.sourceEnd === duration.span.end - offset
    ? partIndexForAbsoluteSourceStart(parts, duration.span.start, offset) : undefined;
}

function siteWithTerminalAdjuncts(
  parts: Lexeme[], start: number, endExclusive: number, input: string,
  offset: number, options?: ParseOptions, locativeRole?: AdviceArgumentRole.Site,
  duration?: AdviceArgument, recurringOnly = false, followingTimeEnd = endExclusive
): AdviceArgument[] | undefined {
  ({ start, endExclusive } = semanticArgumentBounds(parts, start, endExclusive));
  const siteEndingAt = (end: number, role?: AdviceArgumentRole.Site): AdviceArgument | undefined => {
    const site = argumentFromParts(parts, start, end, input, undefined, options);
    // An uncoded qualifier can modify a declared Site noun. Preserve the
    // full nominal without assigning its head's concept to the whole.
    if (role && site && unresolvedObjectArgument(site) && start + 1 < end) {
      const head = resolveMedicationInstructionConcept(key(parts[end - 1]), options);
      if (head?.role === AdviceArgumentRole.Site && head.administrationSiteReference)
        return { ...site, role, span: rangeFor(parts, start, end, offset) };
    }
    return site?.role === AdviceArgumentRole.Site
      ? { ...site, span: rangeFor(parts, start, end, offset) } : undefined;
  };
  // A licensed Duration can follow the complete Site as well as the
  // direct Object. Only the Site receives the locative governor.
  const durationStart = terminalDurationStart(duration, parts, endExclusive, offset);
  if (duration?.quantity && durationStart !== undefined && durationStart > start) {
    const site = siteEndingAt(durationStart);
    if (site) return [site, duration];
  }
  const manner = !recurringOnly && terminalMannerArgument(parts, start, endExclusive, input, offset, options);
  if (manner && manner.start > start) {
    const site = siteEndingAt(manner.start, locativeRole);
    if (site) return [site, manner.argument];
  }
  // A trailing coordinator introduces the independently governed next
  // Time only if both local daughters and the next Time are licensed.
  const positionEnd = endExclusive < followingTimeEnd && endExclusive > start + 2 &&
    coordinationConnectorKind(key(parts[endExclusive - 1])) !== "unknown" &&
    governedTimeOperand(parts, endExclusive, followingTimeEnd, input, options)
    ? endExclusive - 1 : endExclusive;
  for (let index = start + 1; index < endExclusive; index += 1) {
    const recurring = recurringEventTime(parts, index, endExclusive, input, offset, options);
    if (recurring) {
      const site = siteEndingAt(index);
      if (site) return [site, ...recurring];
    }
    if (recurringOnly) continue;
    // A complete weekday and its local point are separate registered
    // daughters, not part of the anatomical nominal that precedes them.
    const event = index + 1 < positionEnd && recurringPositionAt(parts, index, positionEnd, input, options);
    if (event) {
      const split = index + event.length;
      const days = split < positionEnd && weekdayNominalAt({ tokens: parts, options, limit: positionEnd }, split);
      if (days && !days.alternative && days.end === positionEnd) {
        const site = selectedSiteCanEndAt(parts, start, index, followingTimeEnd, input, options) &&
          declaredNominalRole(parts, start, positionEnd, input, options) === undefined &&
          declaredNominalRole(parts, index, positionEnd, input, options) === undefined ? siteEndingAt(index) : undefined;
        const time = site && timeArgumentFromParts(parts, index, split, input, true, options, true);
        const day = time && timeArgumentFromParts(parts, split, positionEnd, input, true, options, true);
        if (site && time?.role === AdviceArgumentRole.Time && day?.role === AdviceArgumentRole.Time) return [site,
          { ...time, span: rangeFor(parts, index, split, offset) },
          { ...day, span: rangeFor(parts, split, positionEnd, offset) }];
      }
    }
    const candidate = internalArgument(key(parts[index]), parts[index].sourceText ?? parts[index].original, options) ??
      timeArgumentFromParts(parts, index, index + 1, input, true, options, true) ??
      resolveCompoundAdviceNominalAt(parts, index)?.argument;
    if (candidate?.role !== AdviceArgumentRole.Time && candidate?.role !== AdviceArgumentRole.MealState) continue;
    const times = timeArgumentsFromParts(parts, index, endExclusive, input, offset,
      undefined, endExclusive, options, true, true);
    // The whole suffix must be selected: a known event cannot hide an unknown
    // tail or a later independently governed complement.
    if (!times || times[times.length - 1]?.span?.end !== offset + parts[endExclusive - 1].sourceEnd) continue;
    const site = siteEndingAt(index);
    if (site) return [site, ...times];
  }
  return undefined;
}

/** The declared quantified workflow noun is one Activity daughter. Its
 * complete bounds are shared by command-boundary and argument selection. */
function quantifiedWorkflowActivityAt(
  parts: Lexeme[], relationStart: number, endExclusive: number, options?: ParseOptions
): { start: number; end: number } | undefined {
  const quantifier = key(parts[relationStart + 1]);
  if (!EVERY_INTERVAL_TOKENS.has(quantifier) ||
      !WORKFLOW_CONTINUATION_LICENSES.has(`${key(parts[relationStart])} ${quantifier}`)) return undefined;
  const nominal = activityEventNominalAt({ tokens: parts, options, limit: endExclusive }, relationStart + 2);
  return nominal ? { start: relationStart + 1, end: nominal.end } : undefined;
}

function localInstructionObjectAt(parts: Lexeme[], start: number, end: number, options?: ParseOptions): boolean {
  const reference = end > start ? resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, end), options)
    : undefined;
  return reference?.role === AdviceArgumentRole.Object && reference.localInstructionObject === true;
}

/** A numeral before a noun or a separate complement can be a count.
 * A medication unit, including a provider unit, selects an Amount. */
export function countedProcedureObject(parts: Lexeme[], start: number, end: number, options?: ParseOptions): boolean {
  return end > start + 1 && !!repeatNumeral(parts, start, start + 1, options) &&
    !medicationAmountAt({ tokens: parts, options, limit: end }, start)?.unit;
}

function resolveDefaultDirectObjectTimeOrSlot(
  c: ActionArgumentParseContext,
  index: number,
  objectEnd: number,
  localDurationStart: number | undefined
): {
  matched: boolean;
  objectEnd: number;
  selectedDoseSlot?: MedicationDoseSlotEventSelection;
  measuredManner?: AdviceArgument;
  selectedMeasuredDoseSlot: boolean;
  typedLocalTimes?: AdviceArgument[];
} {
  const { parts, argumentStart, input, offset, options } = c;
  // Complete registered nominals keep precedence over contained adjuncts.
  const nominalBounds = semanticArgumentBounds(parts, argumentStart, objectEnd);
  const nominalParts = parts.slice(nominalBounds.start, nominalBounds.endExclusive);
  const nominalWords = nominalParts.map(key);
  const slot: MedicationDoseSlotEventSelection = {};
  let completeDoseSlot = medicationDoseSlotNominalEnd(nominalWords, options, true, slot) === nominalWords.length;
  let selectedMeasuredDoseSlot = false;
  const amountSpan = !completeDoseSlot && c.amount?.quantity ? c.amount.span : undefined;
  if (amountSpan) {
    // Reuse the selected measurement daughter; the remaining whole nominal
    // must independently name one complete registered medication dose slot.
    const amountStart = nominalParts.findIndex(part => offset + part.sourceStart === amountSpan.start);
    const amountEnd = amountStart < 0 ? 0 : nominalParts.findIndex((part, idx) =>
      idx >= amountStart && offset + part.sourceEnd === amountSpan.end) + 1;
    if (amountEnd > amountStart && amountStart >= 0) {
      const words = nominalWords.slice(0, amountStart).concat(nominalWords.slice(amountEnd));
      completeDoseSlot = medicationDoseSlotNominalEnd(words, options, true, slot) === words.length &&
        slot.timing !== undefined;
      selectedMeasuredDoseSlot = completeDoseSlot;
    }
  }
  if (completeDoseSlot) {
    return { matched: true, objectEnd: nominalBounds.endExclusive, selectedDoseSlot: slot, selectedMeasuredDoseSlot };
  }
  const nominalSource = sourceFor(parts, argumentStart, objectEnd, input);
  const complete = internalArgument(nominalSource, nominalSource, options) ??
    internalArgument(nominalWords.join(" "), nominalSource, options);
  if (complete) {
    if (complete.role === AdviceArgumentRole.Time || complete.role === AdviceArgumentRole.MealState) {
      return {
        matched: true,
        objectEnd: argumentStart,
        selectedMeasuredDoseSlot: false,
        typedLocalTimes: [{ ...complete, span: rangeFor(parts, argumentStart, objectEnd, offset) }]
      };
    }
    return { matched: true, objectEnd, selectedMeasuredDoseSlot: false };
  }
  // A registered administration reference can select a complete registered
  // Time nominal without promoting that local time into the regimen.
  const referenceTime = localInstructionObjectAt(parts, argumentStart, index, options)
    ? internalArgument(canonicalTokenRange(parts, index, objectEnd),
        trimSemanticText(sourceFor(parts, index, objectEnd, input)), options)
    : undefined;
  const timeEnd = localDurationStart !== undefined && index < localDurationStart
    ? localDurationStart : objectEnd;
  // A measured administration can select a complete recurring Event.
  // Keep its quantifier with Time, outside the direct nominal and Amount.
  // Whole registered Objects and dose slots have already closed above.
  const repeat = dependentRepeatPosition(c.definition, parts, argumentStart, c.segmentEnd, options);
  const quantifier = repeat && weeklyWeekdayFromSurface(key(parts[index])) ? index : index - 1;
  if ((!referenceTime || quantifier === index) && quantifier > argumentStart &&
      (quantifier === index || EVERY_INTERVAL_TOKENS.has(key(parts[quantifier])))) {
    // A clock governor can terminate the direct object search.
    // Its entire selected clock still qualifies the preceding Event.
    const clocks = repeat && timeEnd === c.relIndex && CLOCK_LEAD_TOKENS.has(key(parts[timeEnd]))
      ? referenceClocksAt(parts, timeEnd, input, offset, options) : undefined;
    const end = clocks?.extent ?? timeEnd;
    // A lexical Manner may separate the complete Amount from the Event.
    // All three daughters keep their own spans. An unrecognized interval
    // between them is still part of the open nominal.
    const measured = definitionCanRepresentPrimaryAdministration(c.definition) ? amountSpan : undefined;
    // The count of a quantified Event cannot also extend the
    // direct nominal. Only an independently marked count qualifies.
    let position = quantifier;
    if (repeat) {
      for (let i = argumentStart + 1; i < quantifier; i++) {
        const count = countFrequencyNominalAt({ tokens: parts, options, limit: quantifier }, i);
        if (count?.end === quantifier && count.schedule.count) {
          position = i;
          break;
        }
      }
    }
    const manner = measured && measured.end < offset + parts[position - 1].sourceEnd
      ? terminalMannerArgument(parts, argumentStart, position, input, offset, options) : undefined;
    const boundary = manner?.start ?? position;
    // A direct count of an unmeasured procedural Object cannot
    // supply a Dose. Its quantified Event stays a complete Time
    // even in the absence of an explicit indication.
    const counted = repeat && (countedProcedureObject(parts, argumentStart, quantifier, options) ||
      quantifier === argumentStart + 1 && FREQUENCY_SIMPLE_WORDS[key(parts[argumentStart])] !== undefined);
    if (counted || repeat && repeatNumeral(parts, argumentStart, quantifier, options) ||
        measured && boundary > argumentStart && measured.end === offset + parts[boundary - 1].sourceEnd ||
        repeat && end <= c.segmentEnd &&
          (isExplicitPrnClauseLead(parts, end) || indicatedRepeatTimeEnd(parts, end) ||
            // A second cadence can follow the selected Event or its
            // complete course. It does not take the Event's quantifier.
            (end === c.segmentEnd || c.duration?.span && repeatCourse(c.duration) &&
              c.duration.span.start === offset + parts[end].sourceStart &&
              c.duration.span.end === offset + parts[c.segmentEnd - 1].sourceEnd) &&
              closedCadenceNominalEnd({ tokens: parts, options }, c.segmentEnd) !== undefined ||
            timeEnd === c.relIndex && end < c.segmentEnd &&
              (isExplicitPrnClauseLead(parts, c.segmentEnd) || repeatPurposeAt(parts, c.segmentEnd) ||
                c.relationTimes?.length || c.relation === AdviceRelation.With && c.relationTargetEnd > c.relIndex + 1) ||
            end === c.segmentEnd && PRN_STANDALONE_REASON_LEADS.has(key(parts[end])) && !durationNominalAt(parts, end))) {
      const recurring = recurringEventTime(parts, quantifier, end, input, offset, options, repeat);
      if (recurring && position < quantifier) {
        // Only the complete wording realizes both the count and
        // the position. Clocks keep their own subsequent spans.
        const time = recurring[0], start = parts[position].sourceStart;
        const span = { start: offset + start, end: time.span!.end };
        recurring[0] = { ...time, text: input.slice(start, span.end - offset), span, i18n: undefined };
      }
      if (recurring) return { matched: true, objectEnd: boundary, measuredManner: manner?.argument,
        selectedMeasuredDoseSlot: false, typedLocalTimes: recurring };
    }
  }
  // The selected meal relation qualifies the complete daypart list, not just
  // its last member. Keep every authored daypart outside the measured Object.
  const mealPosition = !!amountSpan && index > argumentStart && amountSpan.end === offset + parts[index - 1].sourceEnd &&
    timeEnd === c.relIndex && timeEnd > index + 1 && c.relationTargetEnd === c.segmentEnd && c.relationTimes?.length === 1 &&
    (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) &&
    c.relationTimes[0].role === AdviceArgumentRole.Time && c.relationTimes[0].normalized === EventTiming.Meal &&
    !c.relationTimes[0].quantity && !c.modality && c.polarity !== AdvicePolarity.Negate &&
    !!c.definition.definesDose && !c.definition.procedural
    ? eventTimingExpressionAt(parts, c.relIndex + 1) : undefined;
  const mealEnd = mealPosition && c.relIndex + 1 + mealPosition.length;
  const sharedMeal = mealPosition?.timing === EventTiming.Meal && mealEnd !== undefined &&
    (mealEnd === c.relationTargetEnd || mealEnd < c.relationTargetEnd &&
      durationNominalAt(parts, mealEnd, c.relationTargetEnd)?.span.end === c.relationTargetEnd) &&
    registeredArgumentEnd(parts, index, c.segmentEnd, input, options, undefined, timeEnd) <= timeEnd &&
    registeredArgumentEnd(parts, c.relIndex + 1, c.relationTargetEnd, input, options, undefined, mealEnd - 1) <= c.relIndex + 1;
  const times = referenceTime?.role === AdviceArgumentRole.Time
    ? [{ ...referenceTime, span: rangeFor(parts, index, objectEnd, offset) }]
    : timeArgumentsFromParts(parts, index, timeEnd, input, offset,
        undefined, timeEnd, options, true, true, sharedMeal ? c.segmentEnd : undefined);
  if (!times) return { matched: false, objectEnd, selectedMeasuredDoseSlot: false };
  return { matched: true, objectEnd: index, selectedMeasuredDoseSlot: false, typedLocalTimes: times };
}

/** An explicit route has its own lexical daughter. Medication fillers and
 * a per-dose connector around it do not turn that route into a product. */
function routeIntroducesActionAmount(c: ActionArgumentParseContext, objectEnd: number): boolean {
  const { parts, argumentStart, offset, amount, routeEndAt } = c;
  if (!routeEndAt || !amount?.quantity || !amount.span || !c.definition.definesDose ||
      c.polarity === AdvicePolarity.Negate || c.definition.procedural ||
      amount.span.end !== offset + parts[objectEnd - 1].sourceEnd ||
      amount.span.start <= offset + parts[argumentStart].sourceStart) return false;
  const start = MEDICATION_OBJECT_FILLERS.has(key(parts[argumentStart])) ? argumentStart + 1 : argumentStart;
  if (start >= objectEnd || offset + parts[start].sourceStart >= amount.span.start) return false;
  const end = routeEndAt(start, false);
  if (end === undefined || end >= objectEnd) return false;
  const next = key(parts[end]) === "per-dose" ? end + 1 : end;
  return next < objectEnd && offset + parts[next].sourceStart === amount.span.start;
}

function refineDefaultDirectObject(
  c: ActionArgumentParseContext,
  object: AdviceArgument | undefined,
  finalManner: AdviceArgument | undefined,
  objectEnd: number,
  selectedDoseSlot: MedicationDoseSlotEventSelection | undefined,
  selectedMeasuredDoseSlot: boolean
): { object: AdviceArgument | undefined; finalManner: AdviceArgument | undefined; directSite?: AdviceArgument } {
  const { parts, argumentStart, input, offset, options } = c;
  if (object && unresolvedObjectArgument(object) && c.polarity !== AdvicePolarity.Negate &&
      c.definition.administrationMethod && !c.definition.procedural) {
    // Only this affirmative administration head selects the complete lexical
    // Site abbreviation. Local procedures and declared whole nominals retain
    // their own argument reading.
    const bounds = semanticArgumentBounds(parts, argumentStart, objectEnd);
    let nominalStart = bounds.start;
    while (nominalStart < bounds.endExclusive && EVENT_ARTICLE_TOKENS.has(key(parts[nominalStart]))) nominalStart++;
    const abbreviation = nominalStart + 1 === bounds.endExclusive
      ? getPrimarySiteMeaningCandidate(parts[nominalStart]) : undefined;
    if (abbreviation) {
      const dosageForm = options?.context?.dosageForm?.trim().toLowerCase().replace(/\s+/g, " ");
      const contextRoute = inferRouteFromContext(options?.context ?? undefined) ??
        (dosageForm ? productRouteHint(dosageForm) : undefined);
      const compatible = !contextRoute || contextRoute === abbreviation.route ||
        Boolean(abbreviation.route && OCULAR_ROUTE_CODES.has(abbreviation.route) && OCULAR_ROUTE_CODES.has(contextRoute));
      const site = compatible ? codingFromSite(abbreviation.text, options) : undefined;
      if (site) object = { ...site, text: object.text };
    }
  }
  if (object && unresolvedObjectArgument(object) && selectedDoseSlot?.timing) {
    // The complete selected nominal owns its labels, not its contained Time.
    const wording = selectedDoseSlotObjectLabels(selectedDoseSlot, object.text, !selectedMeasuredDoseSlot);
    const labels = wording?.labels;
    const dose = labels && !selectedDoseSlot.restrictive && !selectedMeasuredDoseSlot &&
      getMedicationInstructionConcept("medication-dose");
    if (labels && (dose || selectedDoseSlot.restrictive || selectedMeasuredDoseSlot)) object = {
      ...(dose ? argumentFromConceptDefinition(dose, object.text) : object),
      ...(dose && DOSE_SLOT_CONCEPTS.has(selectedDoseSlot.timing) ?
        { components: [DOSE_SLOT_CONCEPTS.get(selectedDoseSlot.timing)!] } : {}),
      normalized: object.normalized, i18n: { ...labels },
      ...(wording?.presentation ? { [argumentPresentation]: wording.presentation } : {}),
      span: rangeFor(parts, argumentStart, objectEnd, offset)
    } as PresentationArgument;
  }
  if (object?.role === AdviceArgumentRole.Object && (c.definition.semanticClass === "medical_advice" ||
      c.definition.applicationVerb && !c.amount?.quantity && !hasAdviceArgumentFacts(object)))
    object = selectDeterminedAdviceObject(c, object, argumentStart, objectEnd,
      c.definition.semanticClass !== "medical_advice");
  if (!finalManner && object?.role === AdviceArgumentRole.Object && !object.conceptId &&
      c.definition.methodBoundMannerConcepts?.length) {
    const bounds = semanticArgumentBounds(parts, argumentStart, objectEnd);
    const qualified = qualifiedInstructionObject(c, bounds.start, bounds.endExclusive);
    if (qualified) {
      object = qualified.object;
      finalManner = qualified.manner;
    }
  }
  if (!finalManner && object && unresolvedObjectArgument(object) && c.definition.applicationVerb) {
    // A registered leading Manner can select an adjacent complete Site without
    // a separate locative word. Whole provider nominals above stay authoritative.
    const last = Math.min(objectEnd - 1, argumentStart +
      medicationInstructionConceptSpanLimit(key(parts[argumentStart]), options));
    for (let end = argumentStart + 1; end <= last; end += 1) {
      const manner = terminalMannerArgument(parts, argumentStart, end, input, offset, options);
      if (!manner || manner.start !== argumentStart) continue;
      const site = argumentFromParts(parts, end, objectEnd, input, undefined, options);
      if (site?.role !== AdviceArgumentRole.Site) continue;
      object = { ...site, span: rangeFor(parts, end, objectEnd, offset) };
      finalManner = manner.argument;
      break;
    }
  }
  if (!finalManner && object?.role === AdviceArgumentRole.Object && !object.conceptId &&
      !object.coding?.code && c.definition.applicationVerb && !c.amount?.quantity) {
    for (let index = argumentStart + 1; index < objectEnd; index += 1) {
      if (!DOSE_UNIT_CONNECTORS.has(key(parts[index]))) {
        // A selected product may precede a Manner and its adjacent Site.
        // All three daughters must be complete, without an implicit quantity.
        if (index === argumentStart + 1 || c.relIndex >= 0) continue;
        const manner = terminalMannerArgument(parts, argumentStart + 1, index, input, offset, options);
        if (!manner) continue;
        const site = argumentFromParts(parts, index, objectEnd, input, undefined, options);
        if (site?.role !== AdviceArgumentRole.Site) continue;
        let material = argumentFromParts(parts, argumentStart, manner.start, input, undefined, options);
        if (material && unresolvedObjectArgument(material))
          material = selectDeterminedAdviceObject(c, material, argumentStart, manner.start, true);
        if (material?.role !== AdviceArgumentRole.Material) continue;
        return { object: { ...material, span: rangeFor(parts, argumentStart, manner.start, offset) },
          finalManner: manner.argument, directSite: { ...site, span: rangeFor(parts, index, objectEnd, offset) } };
      }
      // A registered presentation can qualify a complete material nominal
      // without implying a length. Prefer a complete provider nominal above.
      if (index + 1 === objectEnd) continue;
      const manner = terminalMannerArgument(parts, argumentStart, index, input, offset, options);
      if (!manner || manner.start !== argumentStart || !manner.argument.conceptId) continue;
      const material = argumentFromParts(parts, index + 1, objectEnd, input, undefined, options);
      if (material?.role !== AdviceArgumentRole.Material || !material.conceptId) continue;
      object = { ...material, span: rangeFor(parts, index + 1, objectEnd, offset) };
      finalManner = manner.argument;
      break;
    }
  }
  // Exact provider and typed nominals stay authoritative. The shared quantity
  // owner separates an otherwise opaque measured noun from its Amount once.
  if ((c.definition.semanticClass === "ingest" || c.definition.applicationVerb && c.amount?.quantity) &&
      object?.role === AdviceArgumentRole.Object && !object.conceptId && !object.coding?.code) {
    if (c.amount?.quantity) {
      const amount = c.amount;
      const selectedAmount = amount.span && offset + parts[argumentStart].sourceStart <= amount.span.start &&
        amount.span.end <= offset + parts[objectEnd - 1].sourceEnd ? amount : undefined;
      object = quantifiedEntityArgument(
        parts, argumentStart, objectEnd, input, offset, object.role, options, object, selectedAmount,
        c.definition.applicationVerb && c.definition.definesDose ? c : undefined) ?? object;
    }
    // Resolve the whole measured noun and its head first, including any
    // clinic-supplied concept whose spelling is also a route.
    if (object.role === AdviceArgumentRole.Object && !object.conceptId && !object.coding &&
        !object.codings?.length && !object.components?.length && !object.authoredPhrase &&
        routeIntroducesActionAmount(c, objectEnd)) return { object: undefined, finalManner };
    // Ingest advice already admits qualified fluid nominals. Reuse that
    // lexical owner without inventing a dose unit for an authored container.
    if (c.definition.semanticClass === "ingest" && !object.conceptId) {
      // A single qualified fluid nominal can retain an authored container
      // measure. An unresolved coordination cannot borrow one member's material
      // identity as proof of its complete meaning.
      const coordinated = argumentCoordinationMembers(parts, argumentStart, objectEnd).length > 1;
      const nominal = classifyArgument(parts.slice(argumentStart, objectEnd).map(key).join(" "), coordinated);
      if (nominal.role === AdviceArgumentRole.Substance && nominal.conceptId) {
        object.role = nominal.role;
        object.conceptId = nominal.conceptId;
      }
    }
  }
  return { object, finalManner };
}

/** A registered anatomical nominal and a measured Amount occupy
 * disjoint source slots. Only a complete, already typed Site qualifies;
 * an opaque Object or a provider-selected different role stays intact. */
function measuredDirectSite(c: ActionArgumentParseContext, start: number, end: number,
  allowPostposed = false): AdviceArgument | undefined {
  const { definition, parts, amount, input, offset, options } = c;
  const span = amount?.span;
  if (!definition.definesDose || !definition.acceptsAmount || !definition.administrationMethod ||
      !span || !amount.quantity?.unit || start >= end) return;
  const first = offset + parts[start].sourceStart, last = offset + parts[end - 1].sourceEnd;
  let low = start, high = end;
  if (first < span.start && span.end === last) {
    const index = partIndexForAbsoluteSourceStart(parts, span.start, offset);
    if (index === undefined || index <= start || index >= end) return;
    // The registered per-dose introducer governs the selected Amount.
    // Resolve the actual Site before it, never the Site plus its marker.
    high = isPerDoseMarker(key(parts[index - 1])) ? index - 1 : index;
    if (high <= low) return;
  } else if (allowPostposed && (span.start === first || isPerDoseMarker(key(parts[start])) &&
      start + 1 < end && span.start === offset + parts[start + 1].sourceStart) && span.end < last &&
      !definition.argumentParserConfig?.directObjectRole && !definition.argumentParserConfig?.directObjectCategory) {
    while (low < end && offset + parts[low].sourceEnd < span.end) low++;
    if (low >= end - 1 || offset + parts[low].sourceEnd !== span.end) return;
    low++;
    // A registered locative head may also be a standalone nominal. After
    // a complete measurement, select the actual coded anatomical daughter.
    if (low + 1 < end && administrationSiteHead(parts[low], options) &&
        siteCodingAt(parts, low + 1, end, options)) low++;
  } else return;
  let site = argumentFromParts(parts, low, high, input, undefined, options);
  if (site?.role !== AdviceArgumentRole.Site && high === low + 1) {
    // A single registered site abbreviation token (OS/OU/RE/LE/BE) carries
    // its site candidate annotation even when its bare text is not a site
    // lexeme. The same single-token candidate path used for a whole nominal
    // abbreviation supplies the coded Site here beside the Amount.
    const candidate = getPrimarySiteMeaningCandidate(parts[low]);
    const resolved = candidate ? codingFromSite(candidate.text, options) : undefined;
    if (resolved) site = { ...resolved, text: parts[low].original };
  }
  if (site?.role === AdviceArgumentRole.Site && site.coding?.code)
    return { ...site, span: rangeFor(parts, low, high, offset) };
  let startOfTarget = low, components: NonNullable<AdviceArgument["components"]> | undefined;
  for (let at = low; at < high; at++) {
    const coordination = coordinationConnectorKind(key(parts[at]));
    if (coordination === "unknown") continue;
    if (coordination !== "conjunction" || at === startOfTarget) return;
    const target = codingFromSite(sourceFor(parts, startOfTarget, at, input), options);
    if (!target?.coding?.code) return;
    (components ??= []).push({ role: "head", text: target.text, coding: target.coding },
      { role: "qualifier", text: parts[at].original });
    startOfTarget = at + 1;
  }
  if (!components || startOfTarget === high) return;
  const tail = codingFromSite(sourceFor(parts, startOfTarget, high, input), options);
  if (!tail?.coding?.code) return;
  components.push({ role: "head", text: tail.text, coding: tail.coding });
  const text = trimSemanticText(sourceFor(parts, low, high, input));
  // The measured Method owns the bounded nominal, not its embedded Amount.
  // The native Site coordination still owns target selection and allocation.
  return { role: AdviceArgumentRole.Site, text, normalized: text,
    span: rangeFor(parts, low, high, offset), components };
}

/** An Activity and its displacement are arguments of the same temporal governor,
 * whether the Event is the first complement or follows another one. */
function appendSelectedTemporalArguments(args: AdviceArgument[], times: AdviceArgument[],
  relation: AdviceRelation | undefined, displacement?: AdviceArgument, span?: AdviceArgument["span"]) {
  let activity = false;
  for (const time of times) {
    pushArgument(args, !time.span && span ? { ...time, span } : time);
    if (time.role === AdviceArgumentRole.Activity) activity = true;
  }
  if (!activity || !displacement?.span) return;
  // A duration already selected by the Action cannot supply a second
  // displacement merely because the same measure touches this Event.
  for (const arg of args)
    if (arg.role === AdviceArgumentRole.Duration && arg.span?.start === displacement.span.start &&
        arg.span.end === displacement.span.end) return;
  pushArgument(args, { ...displacement, relation });
}

function appendDefaultRelationArguments(
  c: ActionArgumentParseContext,
  args: AdviceArgument[],
  relationTimes: AdviceArgument[] | undefined,
  measuredEventOffset: boolean,
  semanticEnd: number | undefined
): ReturnType<ActionArgumentParser> | undefined {
  const { parts, segmentEnd, input, offset, options, relation, relIndex, relationTargetEnd, duration } = c;
  const appendLocatedAdjuncts = (locative: AdviceArgumentRole.Site | undefined, elapsed?: AdviceArgument) => {
    const selected = siteWithTerminalAdjuncts(parts, relIndex + 1, relationTargetEnd, input, offset, options,
      locative, elapsed, false, segmentEnd);
    if (!selected) return false;
    // The locative selects only its registered Site. The independently
    // selected adjuncts must not inherit that relation's source span.
    for (const argument of selected) {
      if (argument.role === AdviceArgumentRole.Site) argument.relation = relation;
      pushArgument(args, argument);
    }
    return true;
  };
  const times = relationTimes;
  if (times) {
    const first = relIndex + 1;
    // A polymorphic governor can introduce a direct Time or an anatomical
    // complement. If a Time lookup started over a registered Site, test the
    // original local nominal + adjunct equation before adopting the wide
    // Time. A whole registered provider complement remains authoritative.
    if (c.definition.applicationVerb && relationHasSemanticClass(relation, "locative") &&
        relationTargetEnd > first + 1 && times[0].span?.start === offset + parts[first].sourceStart &&
        !resolveMedicationInstructionConcept(sourceFor(parts, first, relationTargetEnd, input), options) &&
        appendLocatedAdjuncts(AdviceArgumentRole.Site)) return { args, semanticEnd };
    // A single directed civil clock owns its adjacent displacement.
    const time = times[0];
    if (measuredEventOffset && times.length === 1 && duration?.span && duration.quantity &&
        !duration.relation && time.span && time.relation === relation && isClockTimeArgument(time) &&
        duration.span.end === offset + parts[relIndex - 1]?.sourceEnd &&
        time.span.start === offset + parts[relIndex + 1]?.sourceStart) {
      const span = { start: duration.span.start, end: time.span.end };
      pushArgument(args, { ...time, quantity: duration.quantity, text: input.slice(span.start - offset, span.end - offset), span });
    } else appendSelectedTemporalArguments(args, times, relation, measuredEventOffset ? duration : undefined);
    // A separate governed course duration follows the complete Time
    // daughter; keep both selected arguments instead of dropping the tail.
    if (duration?.span && duration.relation &&
        relationHasGrammarFeature(duration.relation, "includeDuration") &&
        times.every(time => !time.span || time.span.end <= duration.span!.start))
      pushArgument(args, duration);
    return { args, semanticEnd };
  }
  if (relation === AdviceRelation.Until &&
      completesStatedLength(parts, relIndex, relationTargetEnd, input, offset))
    return { args, semanticEnd };
  // The registered relation can select either a locative or an elapsed
  // measure. A prior bound medication Amount and a complete measure
  // license the latter; a registered nominal retains its own valence.
  const measuredHead = c.amount?.quantity?.unit && c.amount.span &&
    c.amount.span.end <= offset + parts[relIndex].sourceStart &&
    definitionCanRepresentPrimaryAdministration(c.definition);
  const elapsedCandidate = relation === AdviceRelation.In && relIndex + 1 < relationTargetEnd &&
    (c.definition.semanticClass === "repeat" || measuredHead)
    ? duration ?? parseAnyDurationArgument(parts, relIndex + 1, relationTargetEnd, input, offset)
    : undefined;
  const elapsed = elapsedCandidate?.span && elapsedCandidate.quantity &&
    elapsedCandidate.span.start === offset + parts[relIndex + 1].sourceStart &&
    elapsedCandidate.span.end === offset + parts[relationTargetEnd - 1].sourceEnd &&
    !resolveMedicationInstructionConcept(canonicalTokenRange(parts, relIndex + 1, relationTargetEnd), options)
    ? { ...elapsedCandidate, relation } : undefined;
  const relationDuration = elapsed ?? (relationHasGrammarFeature(relation, "durationComplement")
    ? parseAnyDurationArgument(parts, relIndex + 1, relationTargetEnd, input, offset)
    : undefined);
  const workflowActivity = quantifiedWorkflowActivityAt(parts, relIndex, relationTargetEnd, options);
  const fallbackRole = relation === AdviceRelation.Until ? AdviceArgumentRole.Result
    : relationHasGrammarFeature(relation, "activityFallback") || workflowActivity?.end === relationTargetEnd
      ? AdviceArgumentRole.Activity
      : c.definition.applicationVerb && relationHasSemanticClass(relation, "locative")
        ? AdviceArgumentRole.Site : undefined;
  const complement = relationDuration ??
    (relationHasSemanticClass(relation, "temporal")
      ? knownTemporalActivity(parts, relIndex + 1, relationTargetEnd, input, options) : undefined) ??
    argumentFromParts(parts, relIndex + 1, relationTargetEnd, input, fallbackRole, options);
  // Complete registered sites retain priority. Only an unresolved locative
  // can compose a separately proven Site with complete Manner/Time daughters.
  // Application predicates assign Site as their fallback role even to
  // an opaque locative. It is not an established site until a complete
  // lexical daughter supplies evidence.
  if (complement && relationHasSemanticClass(relation, "locative") &&
      (unresolvedObjectArgument(complement) || fallbackRole === AdviceArgumentRole.Site &&
        complement.role === AdviceArgumentRole.Site && !hasAdviceArgumentFacts(complement))) {
    const measuredSite = measuredDirectSite(c, relIndex + 1, relationTargetEnd);
    if (measuredSite) {
      pushArgument(args, { ...measuredSite, relation });
      return { args, semanticEnd };
    }
    if (appendLocatedAdjuncts(fallbackRole === AdviceArgumentRole.Site ? fallbackRole : undefined,
        c.definition.argumentParserConfig?.directObjectDuration && !c.amount && relationTargetEnd === segmentEnd
          ? duration : undefined)) return { args, semanticEnd };
  }
  const accompaniment = relationHasGrammarFeature(relation, "accompanimentComplement");
  const accompanyingQuantity = !relationDuration && accompaniment
    ? quantifiedEntityArgument(parts, relIndex + 1, relationTargetEnd, input, offset,
        AdviceArgumentRole.Substance, options) : undefined;
  // An instrument may precede the same terminal Duration as a direct
  // object or Site. A complete registered complement retains its extent.
  if (accompaniment && duration?.quantity && c.definition.argumentParserConfig?.directObjectDuration &&
      !c.amount && !accompanyingQuantity?.quantity && relationTargetEnd === segmentEnd &&
      complement && unresolvedObjectArgument(complement) && !complement.components?.length) {
    const end = terminalDurationStart(duration, parts, relationTargetEnd, offset);
    if (end !== undefined && end > relIndex + 1) {
      const instrument = argumentFromParts(parts, relIndex + 1, end, input, undefined, options);
      if (instrument) {
        pushArgument(args, governedActionComplement(instrument, relation, rangeFor(parts, relIndex + 1, end, offset)));
        pushArgument(args, duration);
        return { args, semanticEnd };
      }
    }
  }
  const argument = governedActionComplement(
    accompanyingQuantity?.quantity ? accompanyingQuantity : complement, relation,
    rangeFor(parts, relIndex + 1, relationTargetEnd, offset));
  if (argument && relation === AdviceRelation.Without && unresolvedObjectArgument(argument)) {
    // The governor owns this unresolved complement; it is not an invented
    // imperative or a recognized activity. Keep its complete source bound.
    argument.relation = relation;
    argument.span = trimActionRange(input, rangeFor(parts, relIndex + 1, relationTargetEnd, offset), offset);
  }
  if (argument?.role === AdviceArgumentRole.Object && relationHasSemanticClass(relation, "locative")) {
    // The application valence licenses the complete locative as its Site,
    // even when its anatomy has no registered code. Keep the authored noun.
    if (c.definition.applicationVerb && unresolvedObjectArgument(argument)) argument.role = AdviceArgumentRole.Site;
    argument.relation = relation;
    argument.span = rangeFor(parts, relIndex + 1, relationTargetEnd, offset);
  }
  pushArgument(args, argument);
  if (relation === AdviceRelation.Without && argument?.role === AdviceArgumentRole.MealState && argument.conceptId &&
      actionArgumentRelation(key(parts[relationTargetEnd])) === AdviceRelation.With &&
      relationTargetEnd + 1 < segmentEnd) {
    const start = relationTargetEnd + 1;
    const boundary = relationIndex(parts, start, segmentEnd, options);
    const end = boundary < 0 ? segmentEnd : boundary;
    const material = nominalAccompanimentArgument(parts, start, end, input, offset, AdviceRelation.With, options, duration);
    if (material?.conceptId && (material.role === AdviceArgumentRole.Substance || material.role === AdviceArgumentRole.Material))
      pushArgument(args, material);
  }
  // A complete Site or instrument and a separately governed Duration
  // can both modify this action. Require an exact terminal complement.
  if (argument && duration?.span && (argument.role === AdviceArgumentRole.Site ||
      accompaniment && c.definition.argumentParserConfig?.directObjectDuration &&
        !c.amount && !accompanyingQuantity?.quantity) &&
      relationHasGrammarFeature(duration.relation, "includeDuration") &&
      duration.span.start === offset + parts[relationTargetEnd]?.sourceStart) {
    const tail = semanticArgumentBounds(parts, relationTargetEnd, segmentEnd);
    if (duration.span.end === offset + parts[tail.endExclusive - 1]?.sourceEnd)
      pushArgument(args, duration);
  }
  return undefined;
}

/** A negative comparative Amount selects a measured window. Its
 * denominator is local to this warning, never a recurring dose. */
function comparativeDoseWindow(c: Pick<ActionArgumentParseContext,
  "parts" | "argumentStart" | "segmentEnd" | "input" | "offset" | "options" | "amount">,
  lookahead = false
): AdviceArgument | undefined {
  const { parts, argumentStart, segmentEnd, input, offset, options, amount } = c;
  const comparator = amount?.quantity?.comparator;
  if (comparator !== ">" && comparator !== ">=" || !amount?.span) return;
  const end = partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, offset, argumentStart);
  if (end === undefined || end >= segmentEnd ||
      amount.span.start !== offset + parts[argumentStart].sourceStart) return;
  const at = end + (dottedDoseUnitAt(parts, end - 1) ? 1 : 0);
  if (at >= segmentEnd) return;
  const period = maximumDosePeriodAt({ tokens: parts, options, limit: segmentEnd }, at);
  if (!period || !("period" in period) || period.rolling) return;
  const stop = at + period.tokens.length;
  // Boundary lookahead can see the following guard. The selected
  // complement itself must still consume exactly its own span.
  if (stop !== segmentEnd && !(lookahead && stop < segmentEnd &&
      relationHasGrammarFeature(actionArgumentRelation(key(parts[stop])), "conditionalTail"))) return;
  const inWindow = actionArgumentRelation(key(parts[at])) === AdviceRelation.In;
  if (!(inWindow && period.numericWindow || period.unitDenominator ||
      MAXIMUM_PERIOD_PREPOSITIONS.get(key(parts[at]))?.unitDenominator)) return;
  if (options?.instructionConceptMap && (
      resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, stop), options) ||
      resolveMedicationInstructionConcept(canonicalTokenRange(parts, at, stop), options) ||
      at + 1 < stop && resolveMedicationInstructionConcept(canonicalTokenRange(parts, at + 1, stop), options))) return;
  return { role: AdviceArgumentRole.Time,
    ...(inWindow ? { relation: AdviceRelation.In } : { normalized: "dose-denominator" }),
    text: sourceFor(parts, at, stop, input), span: rangeFor(parts, at, stop, offset),
    quantity: { value: period.period, unit: period.periodUnit } };
}

const previousTimeAmounts = new WeakMap<AdviceArgument, AdviceArgument>();
/** Exact original argument selected beside the local, still unitless Amount. */
export function previousTimeOfAmount(amount: AdviceArgument) { return previousTimeAmounts.get(amount); }

/** A numerical direct complement and a distinct registered anaphoric Time
 * are original daughters of this Action. The local scalar has no unit;
 * only the subsequent utterance can decide whether its antecedent supplies one. */
function measuredPreviousTimeArguments(c: ActionArgumentParseContext): ParsedActionArguments | undefined {
  const { parts, argumentStart: start, segmentEnd: end, offset, input, options, definition } = c;
  if (c.amount || c.polarity || c.modality || start + 1 >= end || !definition.acceptsAmount ||
      !definitionCanRepresentPrimaryAdministration(definition) || !definition.administrationMethod ||
      definition.argumentParserConfig?.directObjectRole || definition.argumentParserConfig?.directObjectCategory) return;
  const initial = key(parts[start]);
  if (INSTRUCTION_NOMINAL_ARTICLES.has(initial)) return;
  const qualified = doseComparatorNumberAt(parts, start, end, initial);
  const scalar = qualified ?? plainClinicalNumberAt({ tokens: parts, options, limit: end }, start);
  if (!scalar || qualified?.rawUnit) return;
  const next = scalar.numericIndex + 1;
  if (next >= end) return;
  const timeAt = c.routeEndAt?.(next, false) ?? next;
  if (timeAt >= end) return;
  const targetStart = timeAt === c.relIndex ? timeAt + 1 : timeAt;
  if (targetStart >= end || c.relIndex >= 0 && (timeAt !== c.relIndex ||
      c.relation !== AdviceRelation.On || c.relationTargetEnd !== end)) return;
  if (!TIMING_ANAPHORA_PHRASES.some(phrase => timeAt + phrase.length === end &&
      matchesTimingAnaphora(parts, timeAt, end, phrase))) return;
  const targetText = sourceFor(parts, targetStart, end, input);
  const target = internalArgument(canonicalTokenRange(parts, targetStart, end), targetText, options);
  if (target && (target.role !== AdviceArgumentRole.Time || !previousTimeConcept(target.conceptId))) return;
  // An exact registered product, including a whole numeric-looking name,
  // wins its nominal. It cannot be dismantled into a clinical Amount.
  if (registeredArgumentEnd(parts, start, end, input, options) > start) return;
  const amount: AdviceArgument = { role: AdviceArgumentRole.Amount, text: sourceFor(parts, start, next, input),
    span: rangeFor(parts, start, next, offset),
    quantity: { value: scalar.value, ...(qualified ? { comparator: qualified.comparator } : {}) } };
  const time: AdviceArgument = { role: AdviceArgumentRole.Time, text: targetText, ...target, ...(c.relation ? { relation: c.relation } : {}),
    span: rangeFor(parts, targetStart, end, offset) };
  previousTimeAmounts.set(amount, time);
  return { args: [amount, time], ownsAmount: true, ownsFrameRelation: true, tailRelationIndex: -1 };
}

const DEFAULT_ACTION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, offset, options, relation, relIndex,
    relationTargetEnd, conditionalTail, duration, separableParticleIndex } = c;
  if (c.polarity === AdvicePolarity.Negate && c.definition.semanticClass === "administration") {
    const window = comparativeDoseWindow(c);
    if (window) return { args: [window], ownsFrameRelation: true };
  }
  const referencedScalar = measuredPreviousTimeArguments(c);
  if (referencedScalar) return referencedScalar;
  // An Object registered under a quantified name may itself
  // contain a clock governor. The whole qualified nominal is
  // unresolved, so none of its internal positions may be scheduled.
  if (options?.instructionConceptMap && c.polarity !== AdvicePolarity.Negate &&
      dependentRepeatPosition(c.definition, parts, argumentStart, segmentEnd, options)) {
    for (let i = argumentStart + 1; i < segmentEnd; i++) {
      const every = EVERY_INTERVAL_TOKENS.has(key(parts[i]));
      const weekday = weeklyWeekdayFromSurface(key(parts[i]));
      // A provider can name the whole counted position or just
      // the complement of its quantifier. Both close the Object.
      if (every || weekday || countFrequencyNominalAt({ tokens: parts, options, limit: segmentEnd }, i)) {
        let registered = registeredArgumentEnd(parts, i, segmentEnd, input, options, AdviceArgumentRole.Object);
        if (every && registered === i) {
          registered = registeredArgumentEnd(parts, i + 1, segmentEnd, input, options, AdviceArgumentRole.Object);
          if (registered <= i + 1) break;
        }
        if (registered === i) {
          if (weekday) break;
          continue;
        }
        const boundary = durationNominalAt(parts, registered, segmentEnd)?.span.end ?? registered;
        if (boundary === segmentEnd || isExplicitPrnClauseLead(parts, boundary)) {
          const object = argumentFromParts(parts, argumentStart, segmentEnd, input, undefined, options);
          if (object && unresolvedObjectArgument(object))
            return { args: [{ ...object, span: rangeFor(parts, argumentStart, segmentEnd, offset) }],
              ownsFrameRelation: true, tailRelationIndex: -1 };
        }
        break;
      }
      if (actionArgumentRelation(key(parts[i]))) break;
    }
  }
  const qualifiedSite = qualifiedSiteArgumentFromParts(
    parts, argumentStart, segmentEnd, input, options, relIndex
  );
  if (qualifiedSite) return { args: parsedArgs(governedActionComplement(qualifiedSite.argument,
    relationHasSemanticClass(relation, "locative") ? relation : undefined,
    rangeFor(parts, qualifiedSite.start, segmentEnd, offset))) };
  const measuredTime = measuredFirstDoseTime(c);
  if (measuredTime) return measuredTime;
  // A measured administration or withholding target owns the whole product
  // purpose as its Object. The nominal’s internal Time is not a dose time.
  if (relation === AdviceRelation.For && c.amount?.span && c.amount.quantity?.unit &&
      (definitionCanRepresentPrimaryAdministration(c.definition) ||
        isMedicationWithholdingHeadCandidate(c.definition, c.polarity === AdvicePolarity.Negate)) && !duration &&
      c.amount.span.start === offset + parts[argumentStart].sourceStart &&
      relIndex > argumentStart && c.amount.span.end <= offset + parts[relIndex - 1].sourceEnd) {
    const purpose = timedActivityNominalAt({ tokens: parts, options, limit: segmentEnd }, relIndex + 1);
    // A selected accompaniment has its own relation after the Object.
    // Keep a temporal anchor (for instance a meal) with the time parser.
    const following = purpose && purpose.end === relationTargetEnd && purpose.end < segmentEnd
      ? actionArgumentRelation(key(parts[purpose.end])) : undefined;
    const companion = purpose && relationHasSemanticClass(following, "accompaniment") &&
        relationIndex(parts, purpose.end + 1, segmentEnd, options) < 0 &&
        !timeArgumentFromParts(parts, purpose.end + 1, segmentEnd, input, false, options)
      ? nominalAccompanimentArgument(parts, purpose.end + 1, segmentEnd, input, offset, following, options)
      : undefined;
    const localTime = purpose && following && relationHasGrammarFeature(following, "timeComplement") &&
      timeArgumentFromParts(parts, purpose.end + 1, segmentEnd, input, true, options, true, following);
    const from = purpose && (purpose.end === segmentEnd || companion || localTime)
      ? partIndexAfterAbsoluteSourceEnd(parts, c.amount.span.end, offset) : undefined;
    const object = purpose && from !== undefined && (from < relIndex || from === relIndex &&
        isMedicationAdministrationMethod(key(parts[purpose.start]), options))
      ? argumentFromParts(parts, from, purpose.end, input, undefined, options) : undefined;
    if (purpose && object && from !== undefined && object.role === AdviceArgumentRole.Object) {
      const qualifier = selectProductPurpose({ ...object, span: rangeFor(parts, from, purpose.end, offset) });
      const args = [qualifier, c.amount];
      if (companion) args.push(companion);
      return { args, ownsFrameRelation: true, tailRelationIndex: localTime ? purpose.end : -1 };
    }
  }
  // This valence owns one nominal complement. An unparsed negative tail must
  // remain source-backed rather than inherit the recognized action's coverage.
  const semanticEnd = relationTargetEnd < segmentEnd &&
    actionArgumentRelation(key(parts[relationTargetEnd])) === AdviceRelation.Without
      ? relationTargetEnd : undefined;
  // A following predicate may start after a selected coordinator.
  // The Action ends before that connector, so its Object must too.
  let objectEnd = separableParticleIndex !== undefined
    ? separableParticleIndex
    : relIndex >= 0 && relIndex < segmentEnd ? relIndex : segmentEnd;
  // A bare adjacent measure belongs to the selected relative Time/Activity.
  // An explicit elapsed-duration governor keeps its independent complement.
  let measuredEventOffset = false;
  let relationTimes = c.relationTimes;
  if (duration?.span && !duration.relation &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
    const start = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
    const measured = start !== undefined && start >= argumentStart
      ? eventOffsetQuantityAt({ tokens: parts, options }, start) : undefined;
    if (!relationTimes && start !== undefined && measured) {
      const bounds = semanticArgumentBounds(parts, relIndex + 1, relationTargetEnd);
      if (start > bounds.start && measured.next === bounds.endExclusive) {
        // Postposed measurements share the same complete Activity daughter.
        // A whole registered nominal takes precedence over a contained head.
        const whole = argumentFromParts(parts, bounds.start, bounds.endExclusive, input, undefined, options);
        const activity = !whole?.conceptId && !whole?.coding?.code
          ? knownTemporalActivity(parts, bounds.start, start, input, options) : undefined;
        if (activity) {
          relationTimes = [{ ...activity, relation, span: rangeFor(parts, bounds.start, start, offset) }];
          measuredEventOffset = true;
        }
      }
    }
    if (start !== undefined && start < objectEnd && measured?.next === relIndex &&
        relationTimes?.some(arg => arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Activity)) {
      objectEnd = start;
      measuredEventOffset = true;
    }
  }
  const selectedManner = terminalMannerArgument(parts, argumentStart, objectEnd, input, offset, options);
  // A complete measured complement cannot govern a detached Manner.
  // Leave the separator and the following constituent to the chart.
  if (selectedManner && selectedManner.start > argumentStart + 1 && c.amount?.span &&
      INSTRUCTION_LEADING_SEPARATORS.has(parts[selectedManner.start - 1].original) &&
      c.amount.span.end === offset + parts[selectedManner.start - 2].sourceEnd)
    return { args: [], semanticEnd: selectedManner.start - 1, ownsFrameRelation: true, tailRelationIndex: -1 };
  let finalManner = selectedManner?.argument, directSite: AdviceArgument | undefined;
  if (selectedManner) objectEnd = selectedManner.start;
  let typedLocalTimes: AdviceArgument[] | undefined;
  // An adjacent selected Duration closes its own nominal. Its quantity cannot
  // turn the preceding complete Time into part of an opaque direct Object.
  const localDurationStart = terminalDurationStart(duration, parts, objectEnd, offset);
  let selectedDoseSlot: MedicationDoseSlotEventSelection | undefined;
  let selectedMeasuredDoseSlot = false;
  const intervalObject = c.boundedDose?.end === objectEnd ? c.boundedDose.object : undefined;
  const firstTime = c.boundedDose?.postposedWeekday ? c.boundedDose.end : argumentStart;
  for (let index = firstTime; !intervalObject && index < objectEnd; index += 1) {
    const clock = parts[index].kind === LexKind.Number ? parseClockAt(parts, index) : undefined;
    // A registered multi-token clock is one lexical Time daughter. Its suffix
    // cannot alone take the preceding clock hour as part of the opaque Object.
    const clockEnd = clock && index + clock.tokens.length <= objectEnd ? index + clock.tokens.length : undefined;
    const candidate = resolveMedicationInstructionConcept(key(parts[index]), options) ??
      (clock && clockEnd !== undefined ? clockTimeArgument(parts, index, clockEnd, input, clock.value) :
        timeArgumentFromParts(parts, index, index + 1, input, true, options, true)) ??
      resolveCompoundAdviceNominalAt(parts, index)?.argument;
    if (candidate?.role === AdviceArgumentRole.Time || candidate?.role === AdviceArgumentRole.MealState) {
      const resolved = resolveDefaultDirectObjectTimeOrSlot(c, index, objectEnd, localDurationStart);
      if (!resolved.matched) continue;
      objectEnd = resolved.objectEnd;
      if (resolved.measuredManner) finalManner = resolved.measuredManner;
      selectedDoseSlot = resolved.selectedDoseSlot;
      selectedMeasuredDoseSlot = resolved.selectedMeasuredDoseSlot;
      if (resolved.typedLocalTimes) typedLocalTimes = resolved.typedLocalTimes;
      break;
    }
  }
  // A postposed ungoverned weekday may complete after the interval
  // nominal. Its own selected Time leaves the same bounded Object.
  const terminalInterval = c.boundedDose?.end === objectEnd ? c.boundedDose.object : undefined;
  let object = terminalInterval ?? argumentFromParts(parts, argumentStart, objectEnd, input, undefined, options,
    c.definition.argumentParserConfig?.directObjectRole);
  // A declared direct continuation may select a qualified medium without
  // an article. Its complete registered nominal, if present, still wins.
  if (object && unresolvedObjectArgument(object) && !hasAdviceArgumentFacts(object) && !c.amount &&
      c.definition.continuationLicenses?.length && argumentStart < objectEnd) {
    const material = modifiedMaterial(parts, argumentStart, objectEnd, input, options, c.definition);
    if (material) object = { ...material, span: rangeFor(parts, argumentStart, objectEnd, offset) };
  }
  // A complete registered nominal retains its whole span. A head licensing
  // an independent Duration can instead close an unresolved object before
  // that selected measure. Governed complements keep their own boundaries.
  const directDuration = localDurationStart !== undefined && localDurationStart >= argumentStart &&
    c.definition.argumentParserConfig?.directObjectDuration && !relation && !c.amount &&
    !typedLocalTimes && !finalManner && object && unresolvedObjectArgument(object) && !object.components?.length;
  if (directDuration) {
    objectEnd = localDurationStart;
    object = argumentFromParts(parts, argumentStart, objectEnd, input, undefined, options,
      c.definition.argumentParserConfig?.directObjectRole);
  }
  // A negative administration can select a medication reference whose
  // noun is part of the registered head. Leave the dose and Site slots alone.
  if (c.polarity === AdvicePolarity.Negate && c.definition.semanticClass === "administration" &&
      c.definition.administrationMethod && !c.definition.procedural && !c.amount?.quantity &&
      object && unresolvedObjectArgument(object) && objectEnd === argumentStart + 1)
    object = selectDeterminedAdviceObject(c, object, argumentStart, objectEnd, true);
  if (object && (
      selectedDoseSlot?.timing ||
      c.definition.semanticClass === "medical_advice" ||
      c.definition.semanticClass === "ingest" ||
      c.definition.applicationVerb ||
      c.definition.methodBoundMannerConcepts?.length ||
      c.polarity !== AdvicePolarity.Negate && c.definition.administrationMethod && !c.definition.procedural &&
        unresolvedObjectArgument(object) && objectEnd - argumentStart <= 2)) {
    const refined = refineDefaultDirectObject(c, object, finalManner, objectEnd, selectedDoseSlot, selectedMeasuredDoseSlot);
    object = refined.object;
    finalManner = refined.finalManner;
    directSite = refined.directSite;
  }
  // The direct nominal constructor owns these selected source bounds,
  // including an unclassified single Object. Publish them before a governed
  // complement or intrinsic directive needs the actual argument occurrence.
  if (object && !object.span && (object.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(object) ||
      c.definition.semanticClass === "repeat" && object.coding && repeatObject(object) &&
        (c.amount?.quantity?.unit || c.options?.instructionConceptMap))) {
    const bounds = semanticArgumentBounds(parts, argumentStart, objectEnd);
    object = { ...object, span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) };
  }
  // The registered product and its measured Amount form one nominal.
  // Preserve a declared whole nominal first; an unrelated suffix is not a
  // product and has no authority to change the medication's participants.
  if (object && unresolvedObjectArgument(object) && !hasAdviceArgumentFacts(object) &&
      c.definition.definesDose && c.definition.administrationMethod && c.amount?.quantity?.unit &&
      objectEnd > argumentStart) {
    const noun = measuredNominalRange(parts, argumentStart, objectEnd, c.amount, offset);
    const role = noun && declaredNominalRole(parts, noun.start, noun.end, input, options);
    if (role === AdviceArgumentRole.Substance || role === AdviceArgumentRole.Material)
      object = quantifiedEntityArgument(parts, argumentStart, objectEnd, input, offset, role, options, undefined, c.amount) ?? object;
  }
  // A reference followed by an unfinished quantified nominal
  // still selects its medication head. Keep the complete Object
  // uncoded and its qualification intact for review.
  if (object && c.definition.semanticClass === "repeat" && !c.definition.definesDose &&
      !c.definition.argumentParserConfig?.directObjectRole && !c.definition.argumentParserConfig?.directObjectCategory &&
      !selectedDoseSlot && !c.amount?.quantity && !object.relation && !object.components?.length &&
      c.polarity !== AdvicePolarity.Negate && unresolvedObjectArgument(object)) {
    for (let split = argumentStart + 1; split < objectEnd; split++) {
      if (!EVERY_INTERVAL_TOKENS.has(key(parts[split]))) continue;
      const head = argumentFromParts(parts, argumentStart, split, input, undefined, options);
      if (head?.coding && repeatMedicationReference(head) &&
          repeatPositionTail(parts, split, objectEnd, input, options) !== undefined) {
        object = { ...object, components: [
          { role: "head", text: head.text, coding: head.coding },
          { role: "qualifier", text: sourceFor(parts, split, objectEnd, input) }
        ] };
      }
      break;
    }
  }
  // The typed Amount already owns its exact source phrase and span. A second
  // untyped copy must not turn a recognized qualified quantity into opaque text.
  const amountOnly = object?.role === AdviceArgumentRole.Object && c.amount?.quantity &&
    (object.text === c.amount.text || c.amount.span &&
      c.amount.span.end === offset + parts[objectEnd - 1]?.sourceEnd &&
      (c.amount.span.start === offset + parts[argumentStart]?.sourceStart ||
       // A per-dose connector introduces the Amount. It is not an Object.
       !object.conceptId && !object.coding && !object.components?.length &&
       isPerDoseMarker(key(parts[argumentStart])) && argumentStart + 1 < objectEnd &&
       c.amount.span.start === offset + parts[argumentStart + 1].sourceStart));
  const measuredSite = !directSite && object && unresolvedObjectArgument(object)
    ? measuredDirectSite(c, argumentStart, objectEnd, true) : undefined;
  if (!measuredSite && !directSite && !finalManner && !typedLocalTimes && c.amount?.span &&
      c.polarity !== AdvicePolarity.Negate && object && unresolvedObjectArgument(object)) {
    const boundary = partIndexAfterAbsoluteSourceEnd(parts, c.amount.span.end, offset, argumentStart);
    if (boundary !== undefined && boundary + 2 < objectEnd &&
        coordinationConnectorKind(key(parts[boundary])) === "conjunction") {
      const start = boundary + 1;
      const wholeSite = registeredArgumentEnd(parts, start, objectEnd, input, options, AdviceArgumentRole.Site);
      const next = wholeSite > start ? wholeSite : start + 1;
      const siblingSite = argumentFromParts(parts, start, next, input, undefined, options);
      const siblingAmount = siblingSite?.role === AdviceArgumentRole.Site && siblingSite.coding?.code
        ? medicationAmountAt({ tokens: parts, options, limit: objectEnd }, next) : undefined;
      const site = siblingAmount?.unit && siblingAmount.end > next
        ? measuredDirectSite(c, argumentStart, boundary, true) : undefined;
      if (site) {
        // Two authored Site/Amount sets name separate recipients. Close
        // the first lexical Action at its own Amount; the overt connector
        // and second Site stay on the original coordination daughters.
        return { args: [site], semanticEnd: boundary, ownsFrameRelation: true, tailRelationIndex: -1 };
      }
    }
  }
  const args = parsedArgs(amountOnly ? undefined : measuredSite ?? object, finalManner, directSite);
  for (const time of typedLocalTimes ?? []) pushArgument(args, time);
  const durationSpan = duration?.span;
  // An upper-bound measure directly introducing a directional Event
  // ("within 30 minutes before breakfast") is that Event's offset, not
  // an independent treatment Duration of the Action.
  const eventBoundDuration = durationSpan && duration!.relation === AdviceRelation.Within && (() => {
    const start = partIndexForAbsoluteSourceStart(parts, durationSpan.start, offset);
    const measure = start !== undefined && start >= argumentStart
      ? eventOffsetQuantityAt({ tokens: parts, options, limit: segmentEnd }, start) : undefined;
    if (measure?.bound !== "maximum" || measure.minutes === undefined) return false;
    const relation = actionArgumentRelation(key(parts[measure.next]));
    // The relation must govern a registered Event: "7 days after opening"
    // stays the Action's own limit.
    return (relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
      !!eventTimingExpressionAt(parts, measure.next + 1);
  })();
  // The quantified Event and its governed companion can precede
  // a separate course. Select the companion before closing on the
  // duration so neither the governor nor its target is lost.
  if (typedLocalTimes && durationSpan && relIndex > 0 && !conditionalTail &&
      relationTargetEnd < segmentEnd && c.definition.semanticClass === "repeat" &&
      typedLocalTimes.some(time => time.authoredPhrase && isLocalRepeatEvent(time))) {
    const boundary = offset + parts[relationTargetEnd].sourceStart;
    if (durationSpan.start === boundary && relationTargetEnd > relIndex + 1 &&
        (relationTimes?.length || relation === AdviceRelation.With) &&
        typedLocalTimes.every(time => time.span && time.span.end <= offset + parts[relIndex].sourceStart)) {
      appendDefaultRelationArguments(c, args, relationTimes, measuredEventOffset, semanticEnd);
      if (!eventBoundDuration) pushArgument(args, duration);
      return { args, semanticEnd };
    }
    if (duration && durationSpan.start > boundary && repeatCourse(duration) &&
        typedLocalTimes.some(time => isClockTimeArgument(time) &&
          time.span?.end === offset + parts[relationTargetEnd - 1].sourceEnd))
      return { args, semanticEnd, trailingCourse: duration };
  }
  if (!eventBoundDuration && (typedLocalTimes || directDuration) && duration && !measuredEventOffset &&
      !(durationSpan && c.relationTimes?.some(time => time.role === AdviceArgumentRole.Time && time.span &&
        time.span.start <= durationSpan.start && durationSpan.end <= time.span.end))) pushArgument(args, duration);
  else if (!eventBoundDuration && relationHasGrammarFeature(relation, "includeDuration") && duration) pushArgument(args, duration);
  else if (!eventBoundDuration && relIndex >= 0 && !conditionalTail &&
      !typedLocalTimes?.some(time => time.span && time.span.start >= offset + parts[relIndex].sourceStart)) {
    const early = appendDefaultRelationArguments(c, args, relationTimes, measuredEventOffset, semanticEnd);
    if (early) return early;
  }
  return { args, semanticEnd };
};
/** A complete registered Container takes precedence over an internal
 * Manner. When both are selected, preserve each source range independently
 * of whether the manner precedes or follows its Container. */
function containerNominals(
  parts: Lexeme[], start: number, end: number, input: string, offset: number, options?: ParseOptions
): AdviceArgument[] {
  const range = semanticArgumentBounds(parts, start, end);
  start = range.start;
  end = range.endExclusive;
  const whole = argumentFromParts(parts, start, end, input, AdviceArgumentRole.Container, options);
  if (!whole || whole.conceptId || whole.coding || whole.components?.length || end <= start + 1)
    return parsedArgs(whole);
  const pair = (from: number, to: number, manner: AdviceArgument): AdviceArgument[] | undefined => {
    const bounds = semanticArgumentBounds(parts, from, to);
    if (bounds.start >= bounds.endExclusive) return undefined;
    const container = argumentFromParts(parts, bounds.start, bounds.endExclusive, input, undefined, options);
    if (container?.role !== AdviceArgumentRole.Container) return undefined;
    container.span = rangeFor(parts, bounds.start, bounds.endExclusive, offset);
    return [container, manner];
  };
  const terminal = terminalMannerArgument(parts, start + 1, end, input, offset, options);
  if (terminal) {
    const args = pair(start, terminal.start, terminal.argument);
    if (args) return args;
  }
  const limit = Math.min(end - 1, start + medicationInstructionConceptSpanLimit(key(parts[start]), options));
  for (let split = limit; split > start; split--) {
    const first = terminalMannerArgument(parts, start, split, input, offset, options);
    if (!first || first.start !== start) continue;
    const args = pair(split, end, first.argument);
    if (args) return args;
  }
  return [whole];
}

const CONTAINER_ACTIVITY_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, options, relIndex } = c;
  // A following guard closes this segment before its relation marker.
  // Neither the Container nor its Activity may consume the next predicate.
  const localRelation = relIndex >= 0 && relIndex < segmentEnd;
  const args = containerNominals(parts, argumentStart, localRelation ? relIndex : segmentEnd, input, c.offset, options);
  let semanticEnd: number | undefined;
  if (localRelation) {
    let activityEnd = c.relationTargetEnd;
    for (let index = relIndex + 1; index < activityEnd; index += 1) {
      const current = key(parts[index]);
      if (ACTION_COORDINATION_CONNECTORS.has(current) && index > relIndex + 1) {
        activityEnd = index; semanticEnd = index; break;
      }
    }
    // For can select a complete native Duration, not only an Activity.
    // Keep the actual governing relation and do not claim a partial bound
    // when additional material remains in the same complement.
    if (c.relation === AdviceRelation.For && activityEnd > relIndex + 1) {
      const bound = durationArgumentAt(parts, relIndex, activityEnd, input, c.offset);
      if (bound?.span?.end === c.offset + parts[activityEnd - 1].sourceEnd) {
        pushArgument(args, { ...bound, relation: c.relation });
        return { args, semanticEnd };
      }
    }
    const target = argumentFromParts(parts, relIndex + 1, activityEnd, input,
      c.relation === AdviceRelation.Until ? AdviceArgumentRole.Result : AdviceArgumentRole.Activity, options);
    if (target && relationHasSemanticClass(c.relation, "temporal")) {
      target.relation = c.relation;
      target.span = rangeFor(parts, relIndex + 1, activityEnd, c.offset);
    }
    pushArgument(args, target);
  }
  return { args, semanticEnd };
};
const THEME_DESTINATION_AMOUNT_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, offset, options, relIndex, amount } = c;
  const themeEnd = relIndex >= 0 ? relIndex : segmentEnd;
  let theme = argumentFromParts(parts, argumentStart, themeEnd, input, AdviceArgumentRole.Theme, options);
  const amountIndex = amount?.span ? partIndexForAbsoluteSourceStart(parts, amount.span.start, offset) : undefined;
  // Scalar and range readers can include or exclude the registered
  // abbreviation period. Both realizations close the same Amount slot.
  const amountEnd = amountIndex !== undefined && amount?.span
    ? partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, offset, amountIndex) : undefined;
  // The selected terminal Amount is a separate daughter of this valence.
  // Complete terminology nominals and unknown material after the quantity
  // retain their own full source instead of being cut at a numeric token.
  if (amountIndex !== undefined && amountIndex >= argumentStart && amountIndex < themeEnd &&
      (amountEnd === themeEnd || amountEnd === themeEnd - 1 && dottedDoseUnitAt(parts, themeEnd - 2)) &&
      !theme?.conceptId && !theme?.coding && !theme?.components?.length)
    // With no nominal to the left, the Amount fills the entire span.
    // Keep the original terminology lookup, including custom Themes.
    theme = amountIndex === argumentStart ? undefined :
      argumentFromParts(parts, argumentStart, amountIndex, input, AdviceArgumentRole.Theme, options);
  const args = parsedArgs(theme);
  if (relIndex >= 0) {
    const targetEnd = amountIndex !== undefined && amountIndex > relIndex ? amountIndex : segmentEnd;
    pushArgument(args, governedPreparationDestination(argumentFromParts(parts, relIndex + 1,
      targetEnd, input, AdviceArgumentRole.Destination, options), c.relation,
      rangeFor(parts, relIndex + 1, targetEnd, offset)));
  }
  pushArgument(args, amount);
  return { args };
};
/** A complete selected nominal has priority. A registered Immediate
 * can also occupy the Time slot next to a shorter complete nominal. */
function nominalWithImmediate(c: ActionArgumentParseContext, object: AdviceArgument | undefined, end: number) {
  if (object?.conceptId || object?.coding || object?.components) return undefined;
  const { parts, argumentStart, input, offset, options } = c;
  const bounds = semanticArgumentBounds(parts, argumentStart, end);
  const start = bounds.endExclusive - 1;
  if (start <= bounds.start || EVENT_TIMING_TOKENS[key(parts[start])] !== EventTiming.Immediate) return undefined;
  let nominal = argumentFromParts(parts, bounds.start, start, input, AdviceArgumentRole.Object, options);
  if (nominal?.role === AdviceArgumentRole.Object && !nominal.conceptId)
    nominal = selectDeterminedAdviceObject(c, nominal, bounds.start, start);
  if (!nominal || !nominal.conceptId && !nominal.coding) return undefined;
  const time = timeArgumentFromParts(parts, start, bounds.endExclusive, input, true, options, true);
  if (time) return { nominal, start, time: { ...time, span: rangeFor(parts, start, bounds.endExclusive, offset) } };
}

const OBJECT_AMOUNT_MATERIAL_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, offset, options, relIndex, relation, amount } = c;
  const args = parsedArgs(amount);
  const amountIndex = amount?.span ? partIndexForAbsoluteSourceStart(parts, amount.span.start, offset) : undefined;
  if (argumentStart < segmentEnd) {
    let objectEnd = amountIndex !== undefined ? amountIndex : segmentEnd;
    if (relIndex >= argumentStart && relIndex < objectEnd) objectEnd = relIndex;
    if (objectEnd > argumentStart) {
      let object = argumentFromParts(parts, argumentStart, objectEnd, input, AdviceArgumentRole.Object, options);
      if (object?.role === AdviceArgumentRole.Object && !object.conceptId)
        object = selectDeterminedAdviceObject(c, object, argumentStart, objectEnd);
      const immediate = nominalWithImmediate(c, object, objectEnd);
      if (immediate) {
        object = immediate.nominal;
        pushArgument(args, immediate.time);
      }
      pushArgument(args, object);
    }
  }
  const amountEnd = amount?.span
    ? partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, offset)
    : undefined;
  // A measured nominal can put the product after the Amount. Its
  // quantity connector and noun precede the independent instrument
  // or Time. The latter still belongs to the governed complement walk.
  if (amountIndex === argumentStart && amountEnd !== undefined && amount?.quantity?.unit) {
    const end = relIndex >= amountEnd ? preparationNominalEnd(c, relIndex) : segmentEnd;
    const start = instructionQuantityNominalStart(parts, amountEnd, end);
    if (start > amountEnd && start < end) {
      const noun = argumentFromParts(parts, start, end, input, AdviceArgumentRole.Object, options);
      if (noun && (noun.role === AdviceArgumentRole.Object || noun.role === AdviceArgumentRole.Theme ||
          noun.role === AdviceArgumentRole.Material || noun.role === AdviceArgumentRole.Substance)) {
        const bounds = semanticArgumentBounds(parts, start, end);
        pushArgument(args, { ...noun, span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) });
      }
    }
  }
  const tailStart = amountEnd !== undefined
    ? Math.min(segmentEnd, relIndex >= amountEnd ? relIndex + 1 : amountEnd)
    : relIndex >= 0 ? relIndex + 1 : segmentEnd;
  if (tailStart < segmentEnd) {
    const targetEnd = c.relationTargetEnd;
    const times = relationHasGrammarFeature(relation, "timeComplement")
      ? timeArgumentsFromParts(parts, tailStart, targetEnd, input, offset, relation, targetEnd, options, false, true) : undefined;
    // A selected initial Amount can be followed by a complete registered
    // nominal. Preserve that whole daughter before splitting its relations.
    const completeTail = !times && amountIndex === relIndex + 1 && tailStart === amountEnd
      ? argumentFromParts(parts, tailStart, segmentEnd, input, AdviceArgumentRole.Material, options) : undefined;
    if (completeTail?.conceptId) {
      pushArgument(args, completeTail);
      return { args };
    }
    if (times || relationHasSemanticClass(relation, "locative") ||
        relationHasGrammarFeature(relation, "accompanimentComplement")) {
      if (times) for (const time of times) pushArgument(args, time);
      // The same bounded complement walk owns Material-first and Time-first
      // preparations, with complete registered nominals retaining precedence.
      let materialIndex = times ? targetEnd : relIndex;
      while (materialIndex < segmentEnd) {
        const materialRelation = actionArgumentRelation(key(parts[materialIndex]));
        if (!relationHasSemanticClass(materialRelation, "locative") &&
            !relationHasGrammarFeature(materialRelation, "accompanimentComplement")) break;
        const next = relationIndex(parts, materialIndex + 1, segmentEnd, options);
        const selected = next >= 0
          ? argumentFromParts(parts, materialIndex + 1, segmentEnd, input, AdviceArgumentRole.Material, options)
          : undefined;
        const complete = selected?.conceptId ? selected : undefined;
        let materialEnd = complete ? segmentEnd : next >= 0 ? next : segmentEnd;
        let alternativeMembers: Array<{ start: number; end: number; connector: string }> | undefined;
        let memberStart = materialIndex + 1, connector = "";
        // Repeated identical governors can belong to one nominal choice.
        // Complete registered nominals above still own their whole extent.
        while (!complete && materialEnd < segmentEnd &&
            coordinationConnectorKind(key(parts[materialEnd - 1])) === "disjunction" &&
            actionArgumentRelation(key(parts[materialEnd])) === materialRelation) {
          if (!alternativeMembers) alternativeMembers = [];
          alternativeMembers.push({ start: memberStart, end: materialEnd - 1, connector });
          connector = key(parts[materialEnd - 1]);
          memberStart = materialEnd + 1;
          const following = relationIndex(parts, memberStart, segmentEnd, options);
          materialEnd = following >= 0 ? following : segmentEnd;
        }
        if (alternativeMembers) alternativeMembers.push({ start: memberStart, end: materialEnd, connector });
        const materialTimes = !complete && relationHasGrammarFeature(materialRelation, "timeComplement")
          ? timeArgumentsFromParts(parts, materialIndex + 1, materialEnd, input, offset,
              materialRelation, materialEnd, options, false, true) : undefined;
        if (materialTimes) for (const time of materialTimes) pushArgument(args, time);
        else {
          // The selected initial Amount already owns this source extent.
          // Only its residual nominal can also fill this bounded Material.
          const materialStart = !complete && amountIndex === materialIndex + 1 &&
              amountEnd !== undefined && amountEnd <= materialEnd ? amountEnd : materialIndex + 1;
          if (materialStart < materialEnd) {
            const coordinated = alternativeMembers
              ? coordinatedTypedArgumentFromParts(parts, materialStart, materialEnd, input, options, alternativeMembers)
              : undefined;
            const material = complete ?? coordinated ?? argumentFromParts(parts, materialStart, materialEnd,
              input, AdviceArgumentRole.Material, options);
            if (!material) break;
            const bounds = semanticArgumentBounds(parts, materialStart, materialEnd);
            pushArgument(args, governedActionComplement(material, materialRelation,
              rangeFor(parts, bounds.start, bounds.endExclusive, offset)));
          }
        }
        materialIndex = materialEnd;
      }
      if (materialIndex > targetEnd)
        return { args, tailRelationIndex: materialIndex < segmentEnd ? materialIndex : -1 };
    } else if (relation === AdviceRelation.Until) {
      const result = completesStatedLength(parts, tailStart - 1, targetEnd, input, offset) ? undefined :
        argumentFromParts(parts, tailStart, targetEnd, input, AdviceArgumentRole.Result, options);
      if (result) pushArgument(args, { ...result, relation, span: rangeFor(parts, tailStart, targetEnd, offset) });
    } else {
      const tail = argumentFromParts(parts, tailStart, segmentEnd, input, AdviceArgumentRole.Material, options);
      if (relationHasSemanticClass(relation, "locative") ||
          relationHasGrammarFeature(relation, "accompanimentComplement") || tail?.conceptId) {
        const bounds = semanticArgumentBounds(parts, tailStart, segmentEnd);
        pushArgument(args, governedActionComplement(tail, relation,
          rangeFor(parts, bounds.start, bounds.endExclusive, offset)));
      }
    }
  }
  return { args };
};
/** An independently selected schedule between an argument and its
 * governor belongs to neither nominal. */
function preparationNominalEnd(c: ActionArgumentParseContext, end: number): number {
  const cadence = c.interleavedCadence;
  if (!cadence || end <= c.argumentStart || cadence.end !== c.offset + c.parts[end - 1].sourceEnd)
    return end;
  return partIndexForAbsoluteSourceStart(c.parts, cadence.start, c.offset) ?? end;
}

const AMOUNT_MATERIAL_DESTINATION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, offset, options, relIndex, relation, relationTargetEnd, amount } = c;
  const args = parsedArgs(amount);
  const amountEnd = amount?.span
    ? partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, offset)
    : undefined;
  const materialStart = instructionQuantityNominalStart(parts, amountEnd ?? argumentStart, segmentEnd);
  const materialEnd = relIndex >= materialStart ? preparationNominalEnd(c, relIndex) : segmentEnd;
  if (materialStart < materialEnd) pushArgument(args, argumentFromParts(
    parts, materialStart, materialEnd, input, AdviceArgumentRole.Material, options
  ));
  let targetIndex = c.conditionalTail ? -1 : relIndex;
  let targetEnd = relationTargetEnd;
  let targetRelation = relation;
  let tailRelationIndex: number | undefined;
  while (targetIndex >= 0 && targetIndex + 1 < targetEnd) {
    let times = relationHasGrammarFeature(targetRelation, "timeComplement")
      ? timeArgumentsFromParts(parts, targetIndex + 1, targetEnd, input, offset, targetRelation, targetEnd, options) : undefined;
    let alternativeTime = false;
    if (times) {
      // The selected Time daughter licenses an overt relation after a
      // disjunction as part of its complete source-backed alternative.
      while (targetEnd < segmentEnd &&
          coordinationConnectorKind(key(parts[targetEnd - 1])) === "disjunction" &&
          relationHasGrammarFeature(actionArgumentRelation(key(parts[targetEnd])), "timeComplement")) {
        alternativeTime = true;
        const next = relationIndex(parts, targetEnd + 1, segmentEnd, options);
        targetEnd = next >= 0 ? next : segmentEnd;
      }
      if (alternativeTime) times = undefined;
    }
    const temporal = alternativeTime || relationHasSemanticClass(targetRelation, "temporal");
    if (temporal) tailRelationIndex = -1;
    if (times) {
      // Each bounded clock or event remains with this action while later
      // complements retain their independent relation and quantity.
      const bounds = semanticArgumentBounds(parts, targetIndex + 1, targetEnd);
      const first = parts[bounds.start], last = parts[bounds.endExclusive - 1];
      for (const time of times) pushArgument(args, { ...time, relation: time.relation ?? targetRelation,
        span: time.span ?? (first && last ? { start: offset + first.sourceStart, end: offset + last.sourceEnd } : undefined) });
    } else {
      const role = !temporal ? AdviceArgumentRole.Destination
        : targetRelation === AdviceRelation.Until ? AdviceArgumentRole.Result
        : relationHasGrammarFeature(targetRelation, "activityFallback") ? AdviceArgumentRole.Activity : AdviceArgumentRole.Time;
      const nominal = argumentFromParts(
        parts, targetIndex + 1, targetEnd, input, role, options
      );
      const quantified = quantifiedEntityArgument(parts, targetIndex + 1, targetEnd, input, offset,
        nominal?.role ?? AdviceArgumentRole.Destination, options);
      const target = quantified?.quantity ? quantified : nominal;
      // Each local complement owns its relation, independently of noun role:
      // saline WITH water TO 100 mL retains both targets.
      if (target) {
        target.relation = targetRelation;
        const bounds = semanticArgumentBounds(parts, targetIndex + 1, targetEnd);
        target.span ??= rangeFor(parts, bounds.start, bounds.endExclusive, offset);
      }
      pushArgument(args, target);
    }
    if (targetEnd >= segmentEnd) break;
    targetIndex = targetEnd;
    targetRelation = actionArgumentRelation(key(parts[targetIndex]));
    // Conditions still hand off immediately. A temporal daughter first gets
    // its own relation-bounded clock probe at the top of this loop.
    if (!targetRelation || relationHasGrammarFeature(targetRelation, "conditionalTail")) {
      tailRelationIndex = targetIndex;
      break;
    }
    const next = relationIndex(parts, targetIndex + 1, segmentEnd, options);
    targetEnd = next >= 0 ? next : segmentEnd;
  }
  return { args, tailRelationIndex };
};
/** A measured complement of a temporal governor fills one Duration
 * argument. A range may contain what would otherwise be another relation.
 * Preserve a separate time, named event or material outside this slot. */
function governedProcedureMeasure(c: ActionArgumentParseContext, end: number) {
  const measure = c.duration;
  if (!measure?.span || !measure.quantity || measure.relation || c.relIndex < 0) return;
  const start = partIndexForAbsoluteSourceStart(c.parts, measure.span.start, c.offset);
  if (start === undefined || start <= c.argumentStart || start >= end) return;
  const governor = start - 1, direct = governor === c.relIndex;
  if (!direct && governor !== c.relationTargetEnd) return;
  const head = direct ? c.relation
    : actionArgumentRelation(key(c.parts[governor]), c.definition.preferredRelationSemanticClasses);
  if (!head || !relationHasGrammarFeature(head, "durationComplement") ||
      !relationHasSemanticClass(head, "temporal")) return;
  const limit = direct ? Math.min(c.relationTargetEnd, end) : end;
  const range = !!measure.quantity.range && limit > start && limit < end &&
    c.offset + c.parts[limit].sourceStart < measure.span.end;
  if (limit <= start || measure.span.end !== c.offset + c.parts[(range ? end : limit) - 1].sourceEnd ||
      direct && c.relationTimes?.some(arg => arg.conceptId || arg.coding || arg.components?.length)) return;
  return { direct, duration: { ...measure, relation: head }, terminal: range || !direct };
}

const AMOUNT_DURATION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const complement = governedProcedureMeasure(c, c.segmentEnd);
  const temporalTarget = !complement?.direct && !c.relationTimes && c.relIndex >= 0 &&
      (c.relation === AdviceRelation.Until || relationHasGrammarFeature(c.relation, "activityFallback"))
    ? argumentFromParts(c.parts, c.relIndex + 1, c.relationTargetEnd, c.input,
        c.relation === AdviceRelation.Until ? AdviceArgumentRole.Result : AdviceArgumentRole.Activity, c.options)
    : undefined;
  if (temporalTarget) {
    temporalTarget.relation = c.relation;
    temporalTarget.span = rangeFor(c.parts, c.relIndex + 1, c.relationTargetEnd, c.offset);
  }
  // The selected temporal Activity owns a measurement inside its complete
  // nominal. That quantity is not a direct Amount of the preceding procedure.
  const temporalAmount = temporalTarget?.role === AdviceArgumentRole.Activity &&
    (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) &&
    temporalTarget.span && c.amount?.span &&
    temporalTarget.span.start <= c.amount.span.start && c.amount.span.end <= temporalTarget.span.end;
  // The registered Material immediately beside a measured dose belongs
  // to the same Action. Keep the Amount as the dose and the noun's own
  // span as its material, distinct from a prepositional accompaniment.
  const heads = c.definition.argumentParserConfig?.primaryConcepts;
  let product: AdviceArgument | undefined;
  if (heads?.length && !temporalAmount && c.amount?.span) {
    const start = partIndexAfterAbsoluteSourceEnd(c.parts, c.amount.span.end, c.offset, c.argumentStart);
    if (start !== undefined && start < c.segmentEnd && (c.relIndex < 0 || start < c.relIndex) &&
        configuredConceptIndex(c.parts, start, start + 1, heads) === start) {
      product = argumentFromParts(c.parts, start, start + 1, c.input, AdviceArgumentRole.Material, c.options);
      if (product) product.span = rangeFor(c.parts, start, start + 1, c.offset);
    }
  }
  // A material before a rate has its own source occurrence, not a scalar
  // dose. Publish the intrinsic port; only the original dimensional
  // daughter can license this reading during lexical composition.
  let rateMaterial: MaterialAtQuantityBoundary | undefined;
  if (!c.amount && c.definition.definesDose && c.definition.administrationDurationIntroducers?.length &&
      c.argumentStart < c.relIndex && c.polarity !== AdvicePolarity.Negate) {
    const declared = declaredNominalRole(c.parts, c.argumentStart, c.relIndex, c.input, c.options);
    if (declared === AdviceArgumentRole.Material || declared === AdviceArgumentRole.Substance ||
        declared === undefined && unregisteredMediumNoun(c.parts, c.argumentStart, c.relIndex, c.options, c.routeEndAt)) {
      const argument = argumentFromParts(c.parts, c.argumentStart, c.relIndex, c.input, AdviceArgumentRole.Material, c.options);
      if (argument && !argument.relation && !argument.quantity &&
          (argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Substance))
        rateMaterial = { argument: { ...argument, span: rangeFor(c.parts, c.argumentStart, c.relIndex, c.offset) },
          quantityStart: c.parts[c.relIndex].sourceStart + c.offset };
    }
  }
  // A procedure may have its own Manner before the first governed
  // complement. Only a complete lexical argument can fill this slot.
  const end = c.relIndex < 0 ? c.segmentEnd : c.relIndex;
  const manner = c.definition.procedural && end > c.argumentStart &&
      (!c.amount?.span || c.amount.span.start >= c.parts[end - 1].sourceEnd + c.offset) &&
      (!c.duration?.span || c.duration.span.start >= c.parts[end - 1].sourceEnd + c.offset)
    ? terminalMannerArgument(c.parts, c.argumentStart, end, c.input, c.offset, c.options, true) : undefined;
  const timeTarget = temporalTarget ?? c.relationTimes?.find(t =>
    t.role === AdviceArgumentRole.Time && t.relation === c.relation && !!t.span);
  const offsetBeforeRelation = !complement && c.duration?.span && !c.duration.relation && c.relIndex >= 0 &&
    (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) && !!timeTarget?.span &&
    (() => {
      const dStart = partIndexForAbsoluteSourceStart(c.parts, c.duration.span.start, c.offset);
      const dEnd = dStart === undefined ? undefined : partIndexAfterAbsoluteSourceEnd(c.parts, c.duration.span.end, c.offset, dStart);
      return dStart !== undefined && !ACTION_DURATION_LEAD_TOKENS.has(key(c.parts[dStart])) && dEnd === c.relIndex;
    })();
  if (offsetBeforeRelation && timeTarget && c.duration?.span) {
    timeTarget.span = { start: c.duration.span.start, end: timeTarget.span!.end };
    if (c.duration.quantity) timeTarget.quantity = c.duration.quantity;
    if (!temporalTarget) {
      timeTarget.text = c.input.slice(c.duration.span.start - c.offset, timeTarget.span.end - c.offset);
      timeTarget.authoredPhrase = true;
    }
  }
  return { rateMaterial, args: parsedArgs(manner?.argument,
    temporalAmount ? undefined : c.amount, product,
    offsetBeforeRelation ? undefined : (complement?.duration ?? c.duration), c.accompaniment, temporalTarget,
    ...(complement?.direct ? [] : c.relationTimes ?? [])),
    ...(complement?.terminal ? { tailRelationIndex: -1 } : {}),
    ...(temporalAmount ? { ownsAmount: true } : {}) };
};
function authoredClockArgument(parts: Lexeme[], at: number, end: number, input: string, offset: number): AdviceArgument {
  return { role: AdviceArgumentRole.Time, authoredPhrase: true,
    text: sourceFor(parts, at, end, input), span: rangeFor(parts, at, end, offset) };
}

/** A measured administration can select an unresolved interval without
 * interpreting its connector as a destination or its last hour as a point. */
function measuredClockAmount(
  parts: Lexeme[], start: number, limit: number, input: string, offset: number, options?: ParseOptions
): ReturnType<typeof boundedClockDoseNominal> {
  if (start + 4 >= limit) return;
  const context = { tokens: parts, options, limit };
  const measure = medicationAmountAt(context, start);
  if (!measure?.unit || measure.range) return;
  // Positive and signed measured Actions share the declared clock interval.
  // Its internal connector is not the next argument's governor.
  const window = framedClockRangeAt(parts, measure.end, limit) ?? clockRangeAt(parts, measure.end, limit);
  if (window ? window.end !== limit : incompleteClockRangeAt(context, measure.end) !== limit) return;
  if (options?.instructionConceptMap &&
      (resolveMedicationInstructionConcept(sourceFor(parts, start, limit, input), options) ||
       resolveMedicationInstructionConcept(sourceFor(parts, measure.end, limit, input), options))) return;
  const amount = parseQuantityArgument(parts, start, measure.end, input, offset, options);
  if (!amount?.quantity?.unit || amount.span?.start !== parts[start].sourceStart + offset ||
      amount.span.end !== parts[measure.end - 1].sourceEnd + offset) return;
  return { end: limit, object: amount, time: authoredClockArgument(parts, measure.end, limit, input, offset) };
}

/** A Clock can modify either side of a dose head. An overt conjunction
 * introduces a new nominal, whose meal modifier stays local to that head. */
/** A complete clock interval can restrict an explicit dose noun on
 * either side. Its internal link does not govern another argument. */
function boundedClockDoseNominal(
  parts: Lexeme[], start: number, limit: number, input: string, offset: number, options?: ParseOptions,
  procedure?: "recipient" | "bare"
): { end: number; object: AdviceArgument; site?: AdviceArgument; time?: AdviceArgument;
  postposedWeekday?: true; precedingWeekday?: AdviceArgument } | undefined {
  if (start >= limit) return;
  const first = start + (DOSE_INTERVAL_DETERMINERS.has(key(parts[start])) ? 1 : 0);
  if (start + 2 >= limit) return;
  const clockArgument = (interval: NonNullable<ReturnType<typeof framedClockRangeAt>>, at: number): AdviceArgument => {
    const label = (clock: typeof interval.left) => clock.secondsSpecified ? clock.value : clock.value.slice(0, 5);
    const low = label(interval.left), high = label(interval.right);
    const argument: AdviceArgument = { role: AdviceArgumentRole.Time, authoredPhrase: true,
      normalized: low + "–" + high, text: sourceFor(parts, at, interval.end, input),
      i18n: clockIntervalLabels(low, high), span: rangeFor(parts, at, interval.end, offset) };
    return procedure ? selectAuthoredClockWindow(argument) : argument;
  };
  const timeAt = (at: number, firstClock = at) => {
    const pending = incompleteClockRangeAt({ tokens: parts, limit, options }, at);
    if (pending) return { end: pending, time: authoredClockArgument(parts, at, pending, input, offset) };
    const interval = framedClockRangeAt(parts, at, limit) ?? clockRangeAt(parts, firstClock, limit);
    return interval && { end: interval.end, time: clockArgument(interval, at) };
  };
  // A procedure may own a complete Time even without a medication
  // argument. A recipient valence can precede the same interval; leave
  // independent objects, measures and other governors to their parsers.
  if (procedure) {
    for (let at = start; at + 2 < limit; at++) {
      const word = key(parts[at]);
      const firstClock = at + (CLOCK_LEAD_TOKENS.has(word) ? 1 : 0);
      const interval = timeAt(at, firstClock);
      if (interval) {
        if (interval.end < limit && !actionArgumentRelation(key(parts[interval.end]))) return;
        const supplied = options?.instructionConceptMap &&
          (resolveMedicationInstructionConcept(sourceFor(parts, start, interval.end, input), options) ??
           resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, interval.end), options));
        if (supplied) return { end: interval.end, object: {
          ...argumentFromConceptDefinition(supplied, sourceFor(parts, start, interval.end, input)),
          span: rangeFor(parts, start, interval.end, offset) } };
        const { time } = interval;
        if (at === start) return { end: interval.end, object: time };
        const object = argumentFromParts(parts, start, at, input, AdviceArgumentRole.Object, options);
        if (object?.role !== AdviceArgumentRole.Object) return;
        return { end: interval.end, object: { ...object, span: rangeFor(parts, start, at, offset) }, time };
      }
      if (procedure !== "recipient" || parts[at].kind !== LexKind.Word ||
          actionArgumentRelation(word) || ACTION_SEQUENCE_MARKERS.has(word) ||
          ACTION_COORDINATION_CONNECTORS.has(word)) return;
    }
    return;
  }
  // A complete Time can itself fill the direct complement of the
  // withholding head. Do not split its connector into a destination,
  // or consume an interval modifying a following dose noun.
  const direct = first === start
    ? timeAt(start) : undefined;
  if (direct && (direct.end === limit || actionArgumentRelation(key(parts[direct.end])) ||
      weekdayNominalAt({ tokens: parts, options, limit }, direct.end)?.end === limit)) {
    if (options?.instructionConceptMap &&
        (resolveMedicationInstructionConcept(sourceFor(parts, start, direct.end, input), options) ||
         resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, direct.end), options))) return;
    return { end: direct.end, object: direct.time };
  }
  if (first + 3 >= limit) return;
  // The dose head selects its whole unresolved temporal complement.
  // Neither end can supply a clock to a separate administration.
  const following = incompleteClockRangeAt({ tokens: parts, limit, options }, first + 1);
  if (following && resolveMedicationInstructionConcept(key(parts[first]), options)?.code === "medication-dose" &&
      (!options?.instructionConceptMap || !resolveMedicationInstructionConcept(sourceFor(parts, start, following, input), options) &&
       !resolveMedicationInstructionConcept(sourceFor(parts, first + 1, following, input), options))) {
    return { end: following, object: { role: AdviceArgumentRole.Object, conceptId: "medication-dose",
      text: sourceFor(parts, start, first + 1, input), span: rangeFor(parts, start, first + 1, offset) },
      time: authoredClockArgument(parts, first + 1, following, input, offset) };
  }
  const pending = incompleteClockRangeAt({ tokens: parts, limit, options }, first, first > start);
  if (pending && pending < limit && resolveMedicationInstructionConcept(key(parts[pending]), options)?.code === "medication-dose") {
    const end = pending + 1;
    if (options?.instructionConceptMap &&
        resolveMedicationInstructionConcept(sourceFor(parts, start, end, input), options)) return;
    // Keep the complete dose nominal when its interval cannot yet
    // identify an administration position. Neither endpoint stands alone.
    return { end, object: { role: AdviceArgumentRole.Object, conceptId: "medication-dose",
      text: sourceFor(parts, start, end, input), span: rangeFor(parts, start, end, offset) } };
  }
  // A complete measured medication nominal may take its own interval.
  // The measurement and bounded Time are distinct immediate complements.
  const nominalStart = INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[start])) ? first : start;
  // A registered noun may govern its own measurement. Keep that noun
  // as the Object even when its quantity is postposed.
  const governor = nominalStart + 3 < limit && isInstructionQuantityNominalConnector(key(parts[nominalStart + 1]))
    ? resolveMedicationInstructionConcept(key(parts[nominalStart]), options) : undefined;
  const measureStart = governor?.role === AdviceArgumentRole.Object ? nominalStart + 2 : nominalStart;
  const measured = medicationAmountAt({ tokens: parts, options, limit }, measureStart);
  // A complete interval follows the whole registered unit. Its
  // period is part of the measurement, not the interval governor.
  const measureEnd = measured?.unit && !measured.range
    ? measured.end + (measured.end < limit && dottedDoseUnitAt(parts, measured.end - 1) ? 1 : 0) : undefined;
  const directWindow = measureEnd !== undefined ? framedClockRangeAt(parts, measureEnd, limit) ??
    clockRangeAt(parts, measureEnd, limit) : undefined;
  // The measured nominal can select its bounded Time after a distinct,
  // adjacent weekday complement too. Keep the original Day expression
  // so that its registered Calendar daughter still owns the exclusion.
  const weekdayWindow = (at: number) => {
    const marker = actionArgumentRelation(key(parts[at]));
    const relation = marker === AdviceRelation.On || marker === AdviceRelation.In ? marker : undefined;
    const start = relation ? at + 1 : at;
    const day = weekdayNominalAt({ tokens: parts, options, limit }, start);
    if (!day || day.alternative || day.end >= limit) return;
    const window = framedClockRangeAt(parts, day.end, limit);
    if (!window) return;
    const argument = timeArgumentFromParts(parts, start, day.end, input, true, options, true);
    if (argument?.role === AdviceArgumentRole.Time)
      return { window, start: day.end, argument: {
        ...argument, relation: relation ?? AdviceRelation.On, span: rangeFor(parts, start, day.end, offset)
      } };
  };
  const beforeWindow = !directWindow && measureEnd !== undefined && measureEnd < limit ? weekdayWindow(measureEnd) : undefined;
  const windowStart = beforeWindow?.start ?? measureEnd;
  const window = directWindow ?? beforeWindow?.window;
  const unresolved = !window && measureEnd !== undefined
    ? incompleteClockRangeAt({ tokens: parts, limit, options }, measureEnd) : undefined;
  // A measured interval can precede a weekday or a separate duration.
  // Leave each complement to its own nominal parser. A weekday can
  // restrict the warning only through the selected calendar daughter.
  const edge = window?.end ?? unresolved;
  const tail = edge !== undefined && edge < limit ? edge : undefined;
  const relation = tail === undefined ? undefined : actionArgumentRelation(key(parts[tail]));
  const day = tail === undefined ? undefined : weekdayNominalAt({ tokens: parts, options, limit },
    relation === AdviceRelation.On || relation === AdviceRelation.In ? tail + 1 : tail);
  const postposedWeekday = day?.end === limit && !day.alternative;
  const bounded = tail !== undefined && relation === AdviceRelation.For &&
    durationNominalAt(parts, tail, limit)?.span.end === limit;
  const measuredEnd = window?.end ?? (unresolved === limit || postposedWeekday || bounded ? unresolved : undefined);
  if (measured && measureEnd !== undefined && measuredEnd !== undefined) {
    const end = measuredEnd;
    if (tail !== undefined && options?.instructionConceptMap &&
        resolveMedicationInstructionConcept(sourceFor(parts, start, limit, input), options)) return;
    const amount = parseQuantityArgument(parts, measureStart, measureEnd, input, offset, options);
    if (!amount?.quantity?.unit || amount.span?.start !== parts[measureStart].sourceStart + offset ||
        amount.span.end !== parts[measureEnd - 1].sourceEnd + offset) return;
    if (options?.instructionConceptMap &&
        (resolveMedicationInstructionConcept(sourceFor(parts, start, end, input), options) ||
         resolveMedicationInstructionConcept(sourceFor(parts, windowStart!, end, input), options))) return;
    // A measured tablet/capsule has both unit morphology and a lexical
    // dosage-form head. A physical unit or a provider nominal is not one.
    const form = resolveMedicationInstructionConcept(parts[measured.end - 1].lower, options);
    const object = governor?.role === AdviceArgumentRole.Object
      ? { ...argumentFromConceptDefinition(governor, sourceFor(parts, start, measureEnd, input)),
        quantity: amount.quantity, span: rangeFor(parts, start, measureEnd, offset) }
      : form?.role === AdviceArgumentRole.Object && isMedicationDosageFormConcept(form.code)
        ? { ...amount, conceptId: form.code } : amount;
    return { end, object, time: window ? clockArgument(window, windowStart!)
      : authoredClockArgument(parts, measureEnd, end, input, offset),
      ...(beforeWindow ? { precedingWeekday: beforeWindow.argument } : {}),
      ...(postposedWeekday ? { postposedWeekday: true as const } : {}) };
  }
  let position = doseIntervalPositionAt(parts, first, limit);
  let site: AdviceArgument | undefined;
  // An Object or Theme licenses a separate bounded Time too. Preserve
  // the declared nominal role: a physical container is not a medication.
  const product = position && resolveMedicationInstructionConcept(key(parts[position.head]), options);
  const whole = position && options?.instructionConceptMap &&
    resolveMedicationInstructionConcept(sourceFor(parts, start, position.end, input), options);
  if (position && product?.code === "product" && !whole) {
    const head = position.head, from = head === first ? start : head;
    const text = sourceFor(parts, from, head + 1, input);
    const object = argumentFromConceptDefinition(product, text);
    if (product === getMedicationInstructionConcept(product.code))
      object.i18n = { ...object.i18n, [inferMedicationLocale(text)]: text };
    object.span = rangeFor(parts, from, head + 1, offset);
    return { end: position.end, object, time: clockArgument(position.interval, position.at) };
  }
  if (position && !whole && position.head === first && product?.code !== "medication-dose" &&
      !DOSE_TARGET_SLOT_HEADS.has(key(parts[first]))) {
    const nominal = argumentFromParts(parts, start, first + 1, input, AdviceArgumentRole.Object, options);
    if (nominal && (nominal.role === AdviceArgumentRole.Object || nominal.role === AdviceArgumentRole.Theme))
      return { end: position.end, object: { ...nominal, span: rangeFor(parts, start, first + 1, offset) },
        time: clockArgument(position.interval, position.at) };
  }
  const point = !position && parseClockAt(parts, first, limit);
  // A time after the named dose may be a further boundary of the hold.
  // It is not safe to treat it as a new amount or as a two-clock list.
  if (point) {
    const head = first + point.tokens.length;
    if (head + 2 >= limit || !RANGE_CONNECTORS.has(key(parts[head + 1])) ||
        resolveMedicationInstructionConcept(key(parts[head]), options)?.code !== "medication-dose") return;
    const right = parseClockAt(parts, head + 2, limit);
    if (!right) return;
    const end = head + 2 + right.tokens.length;
    const text = sourceFor(parts, start, end, input);
    return { end, object: argumentFromParts(parts, start, end, input, AdviceArgumentRole.Object, options) ??
      { role: AdviceArgumentRole.Object, text } };
  }
  if (!position) {
    // A registered anatomical complement can modify the same dose head.
    // It must exhaust the intervening nominal and retain its own span.
    for (let index = first + 1; index + 3 < limit; index++) {
      if (!DOSE_TARGET_SLOT_HEADS.has(key(parts[index])) &&
          resolveMedicationInstructionConcept(key(parts[index]), options)?.code !== "medication-dose") continue;
      const candidate = doseIntervalPositionAt(parts, index, limit);
      if (!candidate || candidate.head !== index) continue;
      const text = sourceFor(parts, first, index, input);
      site = argumentFromResolvedSite(resolveInstructionSite(text, options), text, options);
      if (site?.coding?.code) {
        site.span = rangeFor(parts, first, index, offset);
        position = candidate;
      }
      break;
    }
    if (!position) {
      // A measured Object has the same nominal boundary as a bare one.
      // Keep the measurement on its noun and the interval on the Action.
      const noun = measured?.unit && !measured.range
        ? instructionQuantityNominalStart(parts, measured.end, limit) : first;
      if (noun >= limit || parts[noun].kind !== LexKind.Word || actionArgumentRelation(key(parts[noun]))) return;
      for (let at = noun + 1; at + 2 < limit; at++) {
        const interval = timeAt(at);
        if (interval) {
          if (options?.instructionConceptMap &&
              resolveMedicationInstructionConcept(sourceFor(parts, start, interval.end, input), options)) return;
          const exact = options?.instructionConceptMap &&
            resolveMedicationInstructionConcept(sourceFor(parts, start, at, input), options);
          const nominal = noun !== first && !exact
            ? quantifiedEntityArgument(parts, start, at, input, offset, AdviceArgumentRole.Object, options)
            : argumentFromParts(parts, start, at, input, AdviceArgumentRole.Object, options);
          if (nominal && (nominal.role === AdviceArgumentRole.Object || nominal.role === AdviceArgumentRole.Theme))
            return { ...interval, object: { ...nominal, span: rangeFor(parts, start, at, offset) } };
          return;
        }
        const word = key(parts[at]);
        if (actionArgumentRelation(word) || ACTION_SEQUENCE_MARKERS.has(word) ||
            ACTION_COORDINATION_CONNECTORS.has(word) || parts[at].kind !== LexKind.Word) break;
      }
      return;
    }
  }
  const { head, at, interval, end } = position;
  const text = sourceFor(parts, start, end, input), span = rangeFor(parts, start, end, offset);
  const supplied = (from: number, to: number) => options?.instructionConceptMap &&
    (resolveMedicationInstructionConcept(sourceFor(parts, from, to, input), options) ??
      resolveMedicationInstructionConcept(canonicalTokenRange(parts, from, to), options));
  const exact = supplied(start, end) ?? (first > start ? supplied(first, end) : undefined);
  if (exact?.role === AdviceArgumentRole.Object) {
    return { end, object: { ...argumentFromConceptDefinition(exact, text), span } };
  }
  const noun = key(parts[head]), concept = resolveMedicationInstructionConcept(noun, options);
  if (!DOSE_TARGET_SLOT_HEADS.has(noun) && concept?.code !== "medication-dose" &&
      resolveMedicationInstructionConcept(noun)?.code !== "medication-dose") return;
  if (exact || concept && concept.code !== "medication-dose" || supplied(at, interval.end)) {
    return { end, object: { role: AdviceArgumentRole.Object, text, span } };
  }
  const label = (clock: typeof interval.left) => clock.secondsSpecified ? clock.value : clock.value.slice(0, 5);
  const i18n = clockDoseSlotLabels(label(interval.left) + "–" + label(interval.right));
  const begin = site ? head : start;
  return { end, site, object: { role: AdviceArgumentRole.Object, conceptId: "medication-dose",
    text: site ? sourceFor(parts, begin, end, input) : text,
    normalized: i18n.en, i18n, span: site ? rangeFor(parts, begin, end, offset) : span } };
}

function clockDoseNominal(
  c: ActionArgumentParseContext, end: number, labels: Record<string, string>
): AdviceArgument | undefined {
  const { parts, argumentStart, input, options } = c;
  const members: SelectedInstructionNominal[] = [];
  let connector = "";
  for (let index = argumentStart; index < end;) {
    const start = index;
    if (INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[index]))) index++;
    const left = parseClockAt(parts, index, end);
    if (left) index += left.tokens.length;
    if (index >= end) return undefined;
    const head = key(parts[index++]);
    const concept = resolveMedicationInstructionConcept(head, options);
    if (concept ? concept.code !== "medication-dose" : !DOSE_TARGET_SLOT_HEADS.has(head)) return undefined;
    const right = !left && parseClockAt(parts, index, end);
    if (right) index += right.tokens.length;
    const clock = left || right;
    if (!clock && (!members.length || index < end)) return undefined;
    const value = clock && (clock.secondsSpecified ? clock.value : clock.value.slice(0, 5));
    const i18n = value ? clockDoseSlotLabels(value) : labels;
    members.push({ connector, argument: {
      role: AdviceArgumentRole.Object, conceptId: "medication-dose", text: sourceFor(parts, start, index, input),
      normalized: i18n?.en, i18n
    } });
    if (index === end) break;
    connector = key(parts[index++]);
    if (index === end || coordinationConnectorKind(connector) !== "conjunction") return undefined;
  }
  if (members.length === 1) return members[0].argument;
  const coordinated = coordinateInstructionNominals(sourceFor(parts, argumentStart, end, input), members);
  return coordinated && { ...coordinated, conceptId: "medication-dose" };
}
const OBJECT_DURATION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, offset, options, relIndex, duration } = c;
  let durationIndex = duration?.span ? partIndexForAbsoluteSourceStart(parts, duration.span.start, offset) : undefined;
  if (duration?.span && durationIndex !== undefined && durationIndex > argumentStart &&
      (c.definition.argumentParserConfig?.durationArgumentIntroducers?.indexOf(key(parts[durationIndex - 1])) ?? -1) >= 0) {
    durationIndex--;
    duration.text = sourceFor(parts, durationIndex,
      partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset) ?? segmentEnd, input);
    duration.span = { ...duration.span, start: offset + parts[durationIndex].sourceStart };
  }
  // An observation can select the finding it checks for. A measured
  // duration and a medication's own indication have distinct valences.
  if (c.definition.semanticClass === "observe" && c.definition.procedural &&
      !c.definition.primaryAdministrationHead && !c.definition.administrationMethod &&
      !c.amount && relIndex === argumentStart && c.relation === AdviceRelation.For &&
      argumentStart + 1 < segmentEnd && (!duration || durationIndex !== undefined && durationIndex > argumentStart + 1)) {
    const start = argumentStart + 1, end = Math.min(c.relationTargetEnd, durationIndex ?? segmentEnd);
    const finding = argumentFromParts(parts, start, end, input, AdviceArgumentRole.Object, options,
      AdviceArgumentRole.Object);
    if (finding?.role === AdviceArgumentRole.Object)
      return { ownsFrameRelation: true, args: parsedArgs({ ...finding, relation: c.relation,
        span: rangeFor(parts, start, end, offset) }, duration) };
  }
  // A measured modifier of a complete medication dose noun names its Time,
  // not a period for which the action is held. The selected duration supplies
  // the measurement; the existing nominal walk must own every other token.
  if (c.definition.argumentParserConfig?.medicationConditionEffect && duration?.span && duration.quantity &&
      !duration.relation && durationIndex !== undefined && durationIndex >= argumentStart &&
      (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) &&
      relIndex > durationIndex && !c.conditionalTail) {
    const measured = eventOffsetQuantityAt({ tokens: parts, options, limit: relIndex }, durationIndex);
    const durationEnd = partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset);
    if (measured?.minutes !== undefined && measured.next === relIndex && durationEnd === relIndex) {
      const text = sourceFor(parts, argumentStart, segmentEnd, input);
      const complete = resolveMedicationInstructionConcept(text, options) ??
        resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, segmentEnd), options);
      if (complete) return { ownsFrameRelation: true, args: [{ ...argumentFromConceptDefinition(complete, text),
        span: rangeFor(parts, argumentStart, segmentEnd, offset) }] };
      const words = parts.slice(argumentStart, durationIndex).concat(parts.slice(relIndex, segmentEnd)).map(key);
      const slot: MedicationDoseSlotEventSelection = {};
      const nominalEnd = medicationDoseSlotNominalEnd(words, options, true, slot);
      const eventWords = parts.slice(relIndex + 1, segmentEnd).map(key);
      const event = resolveEventTimingExpression(eventWords);
      const related = event && relatedEventTimingExpression(eventWords.slice(0, event.length), c.relation);
      const dose = getMedicationInstructionConcept("medication-dose");
      const plain = nominalEnd === words.length && slot.timing && !slot.restrictive &&
        slot.relation === c.relation;
      const clocked = !plain && related && event && relIndex + 1 + event.length === segmentEnd &&
        dose && (c.boundedDose?.end === durationIndex ? c.boundedDose.object
          : clockDoseNominal(c, durationIndex, { en: dose.display, ...dose.i18n }));
      if ((plain || clocked) && related && event && dose) {
        const eventEnd = relIndex + 1 + event.length;
        const quantity = measured.bound
          ? { ...duration.quantity, comparator: measured.bound === "minimum" ? ">=" as const : "<=" as const }
          : duration.quantity;
        return { ownsFrameRelation: true, args: [
          clocked ? { ...clocked, text, span: rangeFor(parts, argumentStart, segmentEnd, offset) } :
            { role: AdviceArgumentRole.Object, text, normalized: dose.display,
              ...(words.some(word => DOSE_TARGET_SLOT_HEADS.has(word)) ? { conceptId: dose.code } : {}),
              i18n: { en: dose.display, ...dose.i18n },
              span: rangeFor(parts, argumentStart, segmentEnd, offset) },
          { role: AdviceArgumentRole.Time, text: sourceFor(parts, durationIndex, eventEnd, input),
            normalized: event.timing, relation: c.relation, quantity,
            span: rangeFor(parts, durationIndex, eventEnd, offset) }
        ] };
      }
    }
  }
  let objectEnd = durationIndex !== undefined ? durationIndex : segmentEnd;
  if (relIndex >= argumentStart && relIndex < objectEnd) objectEnd = relIndex;
  // A retention head selects where its object remains, independently of
  // how long it remains there. A complete clock or calendar is still a Time.
  // A medication withholding head instead keeps an opaque calendar as Time.
  const location = c.definition.semanticClass === "retain" &&
    !c.definition.argumentParserConfig?.medicationConditionEffect && !c.conditionalTail &&
    relIndex >= argumentStart && relationHasSemanticClass(c.relation, "locative");
  const targetEnd = location && durationIndex !== undefined
    ? Math.min(durationIndex, c.relationTargetEnd) : c.relationTargetEnd;
  // A whole registered Object already contains the governor. It leaves
  // only the independently measured duration for the retention head.
  if (location && options?.instructionConceptMap && relIndex > argumentStart && targetEnd > relIndex + 1) {
    const text = sourceFor(parts, argumentStart, targetEnd, input);
    const complete = resolveMedicationInstructionConcept(text, options) ??
      resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, targetEnd), options);
    if (complete?.role === AdviceArgumentRole.Object) return { ownsFrameRelation: true,
      args: parsedArgs({ ...argumentFromConceptDefinition(complete, text),
        span: rangeFor(parts, argumentStart, targetEnd, offset) }, duration) };
  }
  const permitsCriterion = c.definition.semanticClass === "avoidance" &&
    relIndex > argumentStart && c.relation === AdviceRelation.Until;
  let localTime = relIndex >= argumentStart && relIndex + 1 < segmentEnd &&
    (!duration || durationIndex !== undefined && durationIndex >= targetEnd) && !c.conditionalTail
      ? relationHasGrammarFeature(c.relation, "timeComplement")
        ? timeArgumentFromParts(parts, relIndex + 1, targetEnd, input, true, options, true) ??
          // A governor can select both a Time and a companion. If no actual
          // Time was found, leave an unregistered companion as authored text.
          argumentFromParts(parts, relIndex + 1, targetEnd, input,
            location ? AdviceArgumentRole.Site :
              relationHasGrammarFeature(c.relation, "accompanimentComplement") ? undefined : AdviceArgumentRole.Time,
            options, permitsCriterion ? AdviceArgumentRole.Result : undefined)
        // A temporal event nominal remains an Activity; it never becomes an
        // executable clock or steals its governor's preceding object.
        : relationHasSemanticClass(c.relation, "temporal") &&
            relationHasGrammarFeature(c.relation, "activityFallback")
          ? knownTemporalActivity(parts, relIndex + 1, c.relationTargetEnd, input, options)
          : undefined
      : undefined;
  // A measured nominal after a temporal governor fills its own
  // complement slot. A registered Object keeps its role. Otherwise
  // use the ordinary Activity reading of a non-clock complement.
  if (localTime && c.definition.argumentParserConfig?.medicationConditionEffect &&
      (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) &&
      parts[relIndex + 1]?.kind === LexKind.Number && !isClockTimeArgument(localTime)) {
    const first = relIndex + 1;
    if (localTime.role === AdviceArgumentRole.Object || localTime.role === AdviceArgumentRole.Activity)
      localTime = { ...localTime, span: rangeFor(parts, first, targetEnd, offset) };
    else if (localTime.role === AdviceArgumentRole.Time && !hasAdviceArgumentFacts(localTime)) {
      const members = argumentCoordinationMembers(parts, first, targetEnd);
      if (members.length && members[members.length - 1].end === targetEnd && members.every(member => {
        const amount = medicationAmountAt({ tokens: parts, options, limit: member.end }, member.start);
        return amount?.unit && (amount.end === member.end ||
          unregisteredMediumNoun(parts, instructionQuantityNominalStart(parts, amount.end, member.end), member.end, options));
      })) localTime = { ...localTime, role: AdviceArgumentRole.Activity, span: rangeFor(parts, first, targetEnd, offset) };
    }
  }
  if (permitsCriterion && localTime?.role === AdviceArgumentRole.Result && !localTime.span) {
    const bounds = semanticArgumentBounds(parts, relIndex + 1, targetEnd);
    localTime = { ...localTime, span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) };
  }
  if (localTime?.role === AdviceArgumentRole.Time &&
      (weekdayNominalAt({ tokens: parts, options, limit: targetEnd }, relIndex + 1)?.end === targetEnd ||
        (c.definition.semanticClass === "activity" && c.definition.procedural ||
          c.definition.argumentParserConfig?.medicationConditionEffect &&
            (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After)) &&
          clockArgumentFromParts(parts, relIndex + 1, targetEnd, input)?.normalized === localTime.normalized &&
          localTime.normalized !== undefined)) {
    localTime.span = rangeFor(parts, relIndex + 1, targetEnd, offset);
  }
  // The typed local daughter owns its governor even when its registered role
  // is Activity or Result; the preceding nominal does not inherit that relation.
  if (localTime) localTime.relation = c.relation;
  let localTimes: AdviceArgument[] | undefined;
  let selectedDoseSlot: MedicationDoseSlotEventSelection | undefined;
  let boundedDose = c.boundedDose?.end === objectEnd ? c.boundedDose.object : undefined;
  // A single clock may modify a dose noun or fill its own Time slot.
  // Keep a following weekday as a separate selected calendar in both
  // readings. A registered Object retains its whole lexical extent.
  if (!boundedDose && c.definition.argumentParserConfig?.medicationConditionEffect &&
      (!localTime || localTime.role === AdviceArgumentRole.Time)) {
    const governed = !!localTime && (c.relation === AdviceRelation.On ||
      c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After);
    const first = governed ? relIndex + 1 : argumentStart;
    const limit = governed ? targetEnd : objectEnd;
    const head = first < limit && DOSE_TARGET_SLOT_HEADS.has(key(parts[first]));
    const start = head ? first + 1 : first;
    const directed = c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After;
    if (governed && directed && start + 1 === limit && unresolvedHourAt(parts, start, limit, options))
      localTime = { ...pendingHourArgument(parts, start, offset), relation: c.relation };
    const position = weekdayAfterClock(parts, argumentStart, start, limit, input, offset, options, directed);
    const supplied = (end: number) => options?.instructionConceptMap &&
      (resolveMedicationInstructionConcept(sourceFor(parts, argumentStart, end, input), options) ||
        resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, end), options));
    if (position) {
      const dose = head && getMedicationInstructionConcept("medication-dose");
      const slot = dose && clockDoseNominal(c, position.tail, { en: dose.display, ...dose.i18n });
      if (slot) {
        boundedDose = slot;
        objectEnd = position.tail;
        localTime = position.calendar;
      } else if (!head) {
        if (!governed) objectEnd = argumentStart;
        localTime = { ...position.point, relation: governed ? c.relation : undefined };
        localTimes = [position.calendar];
      }
    }
    // When a governor introduces the day itself, the direct nominal
    // already ends immediately before it.
    if (!boundedDose && localTime?.span && !localTimes && relIndex > argumentStart &&
        (c.relation === AdviceRelation.In || c.relation === AdviceRelation.On) &&
        weekdayNominalAt({ tokens: parts, options, limit: targetEnd }, relIndex + 1)?.end === targetEnd &&
        !supplied(objectEnd)) {
      const dose = getMedicationInstructionConcept("medication-dose");
      if (dose) boundedDose = clockDoseNominal(c, objectEnd, { en: dose.display, ...dose.i18n });
    }
  }
  // A bare weekday can precede a separately governed clock. The clock
  // occupies its own Time slot and does not extend the measured Object.
  const governedClock = localTime && !localTimes &&
    (c.relation === AdviceRelation.On || c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) &&
    objectEnd > argumentStart + 1 && (isClockTimeArgument(localTime) ||
      !localTime.normalized && (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After));
  if (!boundedDose && (!localTime || governedClock) && c.definition.argumentParserConfig?.medicationConditionEffect) {
    selectedDoseSlot = {};
    const words = parts.slice(argumentStart, objectEnd).map(key);
    const nominalEnd = medicationDoseSlotNominalEnd(words, options, false, selectedDoseSlot);
    const nominalEvent = nominalEnd === undefined ? resolveEventTimingExpression(words) : undefined;
    // Without a dose head or temporal governor, a meal is the action's
    // physical nominal. A contained meal word cannot prove an omitted dose.
    const physicalMeal = nominalEvent && MEAL_TIMING_BY_RELATION.get("with")?.has(nominalEvent.timing);
    // An affirmative withholding head also selects a measured dose before
    // a bare weekday. Both nominals must be complete, and a registered
    // whole Object keeps its own meaning.
    let timeStart = argumentStart + (nominalEnd ?? 0);
    if (nominalEnd === undefined && !physicalMeal && c.polarity !== AdvicePolarity.Negate) {
      const context = { tokens: parts, limit: objectEnd, options };
      const scope = c.boundedDose?.object.role === AdviceArgumentRole.Time || c.boundedDose?.postposedWeekday
        ? c.boundedDose : undefined;
      const dose = scope ? undefined : medicationAmountAt(context, argumentStart);
      const next = scope?.end ?? (dose?.unit && !dose.range && dose.end < objectEnd
        ? dose.end + (dottedDoseUnitAt(parts, dose.end - 1) ? 1 : 0) : undefined);
      const day = next !== undefined && next < objectEnd ? weekdayNominalAt(context, next) : undefined;
      if (next !== undefined && day?.end === objectEnd && (!governedClock || !day.alternative) &&
          !resolveMedicationInstructionConcept(sourceFor(parts, argumentStart, objectEnd, input), options) &&
          !resolveMedicationInstructionConcept(words.join(" "), options)) timeStart = next;
    }
    const whole = !physicalMeal && timeArgumentFromParts(parts, timeStart, objectEnd, input, true, options, true);
    const times = physicalMeal ? undefined : whole ? [{ ...whole, span: rangeFor(parts, timeStart, objectEnd, offset) }]
      : timeArgumentsFromParts(parts, timeStart, objectEnd, input, offset,
        undefined, objectEnd, options, true, true);
    // A complete dose noun or the existing omitted-medication target precedes
    // its calendar daughters. Physical objects cannot pass this temporal proof.
    if (times?.length && times.every(argument => argument.role === AdviceArgumentRole.Time) &&
        (!localTime || timeStart > argumentStart && nominalEnd === undefined)) {
      if (localTime) {
        times.push(localTime);
        localTime = undefined;
      }
      localTimes = times;
      objectEnd = timeStart;
      if (c.boundedDose?.end === objectEnd) boundedDose = c.boundedDose.object;
    }
  }
  // A procedure with a direct Object can take a quantified Event
  // and its own clock. Preserve complete registered object names.
  if (c.definition.procedural && c.definition.semanticClass === "activity" &&
      !c.conditionalTail && (!localTime || localTime.role === AdviceArgumentRole.Time)) {
    const end = durationIndex ?? segmentEnd;
    for (let i = argumentStart + 1; i < objectEnd; i++) {
      if (!EVERY_INTERVAL_TOKENS.has(key(parts[i]))) continue;
      const times = recurringEventTime(parts, i, end, input, offset, options);
      if (!times || resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, objectEnd), options) ||
          resolveMedicationInstructionConcept(sourceFor(parts, argumentStart, end, input), options)) continue;
      objectEnd = i;
      localTime = undefined;
      localTimes = times;
      break;
    }
  }
  // A measured delay after the recipient or the object of an activity
  // specifies when to act. Retain the governor on its own duration.
  if (duration?.quantity && durationIndex === relIndex + 1 && relIndex > argumentStart &&
      (c.definition.argumentParserConfig?.directObjectCategory === "recipient" ||
        c.definition.procedural && c.definition.semanticClass === "activity") &&
      (c.relation === AdviceRelation.After || c.relation === AdviceRelation.In))
    duration.relation ??= c.relation;
  if (duration && relationHasGrammarFeature(c.relation, "includeDuration")) duration.relation ??= c.relation;
  let object = boundedDose ?? (objectEnd > argumentStart
    ? argumentFromParts(parts, argumentStart, objectEnd, input,
      c.definition.argumentParser === "bare-duration" ? undefined : AdviceArgumentRole.Object, options)
    : undefined);
  // Once a Time daughter has taken its own span, check just the selected
  // object. The dose slot must cover that whole daughter, including any
  // restrictor. A calendar elsewhere in the action cannot supply its event.
  if ((localTime?.role === AdviceArgumentRole.Time || localTimes?.length) &&
      c.definition.argumentParserConfig?.medicationConditionEffect && object && unresolvedObjectArgument(object)) {
    selectedDoseSlot = {};
    medicationDoseSlotNominalEnd(parts.slice(argumentStart, objectEnd).map(key), options, true, selectedDoseSlot);
  }
  if (object && unresolvedObjectArgument(object) && selectedDoseSlot?.timing) {
    // The existing nominal walk proved the whole single slot. Preserve its
    // registered labels here; exact configured objects and opaque qualifiers
    // never borrow a contained event for translation.
    const wording = selectedDoseSlotObjectLabels(selectedDoseSlot, object.text);
    const labels = wording?.labels;
    const dose = labels && !selectedDoseSlot.restrictive && getMedicationInstructionConcept("medication-dose");
    if (labels && (dose || selectedDoseSlot.restrictive)) object = {
      ...(dose ? argumentFromConceptDefinition(dose, object.text) : object),
      ...(dose && DOSE_SLOT_CONCEPTS.has(selectedDoseSlot.timing) ?
        { components: [DOSE_SLOT_CONCEPTS.get(selectedDoseSlot.timing)!] } : {}),
      normalized: selectedDoseSlot.restrictive ? object.normalized : labels.en ?? object.normalized,
      i18n: { ...labels },
      ...(wording?.presentation ? { [argumentPresentation]: wording.presentation } : {}),
      span: rangeFor(parts, argumentStart, objectEnd, offset)
    } as PresentationArgument;
  }
  if (object?.role === AdviceArgumentRole.Object) {
    const nominalEnd = boundedDose?.span && c.boundedDose?.time
      ? partIndexAfterAbsoluteSourceEnd(parts, boundedDose.span.end, offset) : undefined;
    object = selectDeterminedAdviceObject(c, object, argumentStart, nominalEnd ?? objectEnd);
  }
  if (object && !duration && !localTime && !localTimes && objectEnd === segmentEnd &&
      c.definition.argumentParserConfig?.directObjectCategory === "recipient" && unresolvedObjectArgument(object) &&
      !(objectEnd < parts.length && relationHasSemanticClass(actionArgumentRelation(key(parts[objectEnd])), "temporal"))) {
    const immediate = nominalWithImmediate(c, object, objectEnd);
    if (immediate && isClinicalContact(immediate.nominal)) {
      // The authored lexeme can differ from the normalized timing token.
      // Either spelling may have its own caller-declared meaning.
      const token = parts[immediate.start], canonical = key(token);
      const supplied = options?.instructionConceptMap &&
        (resolveMedicationInstructionConcept(token.original, options) !== resolveMedicationInstructionConcept(token.original) ||
         resolveMedicationInstructionConcept(canonical, options) !== resolveMedicationInstructionConcept(canonical));
      if (!supplied) {
        object = immediate.nominal;
        objectEnd = immediate.start;
        localTime = immediate.time;
      }
    }
  }
  // A declared compound head may have consumed its own nominal. Recover it
  // only from an already registered same-action prefix and registered nominal
  // suffix; a bare head or an explicit complement never gains another target.
  const implicitConcept = !object && c.definition.argumentParserConfig?.implicitMatchedConcept;
  if (implicitConcept) {
    const matched = sourceFor(parts, c.actionIndex, argumentStart, input);
    for (const alias of c.definition.aliases ?? []) {
      if (alias.length >= matched.length ||
          matched.slice(0, alias.length).toLowerCase() !== alias.toLowerCase() ||
          resolveMedicationInstructionAction(alias, options)?.code !== c.definition.code) continue;
      const text = matched.slice(alias.length).trim();
      const nominal: AdviceArgument | undefined = internalArgument(text, text, options) ??
        argumentFromResolvedSite(resolveInstructionSite(text, options), text, options, implicitConcept);
      if (nominal?.conceptId !== implicitConcept) continue;
      const end = rangeFor(parts, c.actionIndex, argumentStart, offset).end;
      object = { ...nominal, span: { start: end - text.length, end } };
      break;
    }
  }
  if (object && c.definition.argumentParserConfig?.medicationConditionEffect) {
    const measured = quantifiedEntityArgument(parts, argumentStart, objectEnd, input, offset,
      AdviceArgumentRole.Object, options, object);
    // A named measured Object owns its quantity, including when the
    // noun has no dictionary entry. A complete configured name wins.
    if (measured?.quantity && (measured.conceptId === "medication-dose" || measured.conceptId === "product" ||
        measured.quantity.unit && unresolvedObjectArgument(object) && (measured.normalized !== measured.quantity.unit ||
          objectEnd === segmentEnd && dottedDoseUnitAt(parts, objectEnd - 2) === measured.quantity.unit)))
      object = measured;
  }
  // This intrinsic nominal already owns these token bounds. Retain them
  // before its lexical valence is registered, rather than recovering them later.
  if (object?.role === AdviceArgumentRole.Object && !object.span) {
    const bounds = semanticArgumentBounds(parts, argumentStart, objectEnd);
    object = { ...object, span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) };
  }
  // An activity that also accepts a dose has one direct complement.
  // A count inside a longer nominal belongs to that object. Only a
  // complete, unit-bearing measure can occupy the slot as an Amount.
  if (c.definition.procedural && c.definition.definesDose && c.amount?.span &&
      object?.role === AdviceArgumentRole.Object && object.span &&
      object.span.start <= c.amount.span.start && c.amount.span.end <= object.span.end) {
    if (!hasAdviceArgumentFacts(object) && c.amount.quantity?.unit &&
        c.amount.span.start === object.span.start && c.amount.span.end === object.span.end)
      object = c.amount;
    return { ownsAmount: true, args: parsedArgs(object, duration, localTime, ...(localTimes ?? [])) };
  }
  return { args: parsedArgs(object, duration, localTime, ...(localTimes ?? [])) };
};
function configuredConceptIndex(parts: Lexeme[], start: number, end: number,
  concepts: readonly string[] | undefined): number {
  if (!concepts?.length) return -1;
  for (let index = start; index < end; index += 1) {
    if (concepts.indexOf(key(parts[index])) >= 0) return index;
  }
  return -1;
}
/** The selected concept supplies the Material role. A registered
 * qualifier realizes that same head without redefining its valence. */
export function nativeDeclaredMaterial(argument: AdviceArgument | undefined): boolean {
  return argument?.role === AdviceArgumentRole.Material && !!argument.conceptId;
}

/** Resolve the two selected words as a modifier and its medium. A
 * supplied whole nominal or a wider unresolved description always wins. */
function modifiedMaterial(
  parts: Lexeme[], start: number, end: number, input: string, options?: ParseOptions,
  governor?: ActionDefinition
): AdviceArgument | undefined {
  if (end !== start + 2) return undefined;
  const text = sourceFor(parts, start, end, input), locale = inferMedicationLocale(text);
  const order = getInstructionActionLocaleAdapter(locale).materialQualifier;
  if (!order) return undefined;
  const before = order.position === "before";
  const word = parts[before ? start : end - 1], head = parts[before ? end - 1 : start];
  const modifier = resolveMedicationInstructionAction(word.original, options) ??
    resolveMedicationInstructionAction(key(word), options);
  if (!modifier || (governor ? !governor.continuationLicenses?.length : !modifier.materialModifier)) return;
  const nominal = directNominalArgument(key(head), head.original, options) ??
    resolveAdviceNominalArgument(key(head), head.original);
  if (!nominal || nominal.role !== AdviceArgumentRole.Substance && !nativeDeclaredMaterial(nominal)) return;
  const concept = nominal.conceptId;
  if (governor && (!before || !concept ||
      !governor.continuationLicenses?.some(license => license.candidateAction === modifier.code &&
        !license.previousKinds?.length && !license.previousConcepts?.length &&
        (license.nextConcepts?.indexOf(concept) ?? -1) >= 0))) return;
  const labels = { en: modifier.display, ...modifier.i18n };
  if (!nominal.i18n) return undefined;
  // The registered modifier and typed medium license the construction.
  // A locale's rendering result is not a new grammatical constraint.
  let materialLocale = false;
  for (const target of localeKeys(nominal.i18n, labels)) {
    if (localizedValue(nominal.i18n, target) !== undefined && localizedValue(labels, target) !== undefined &&
        getInstructionActionLocaleAdapter(target).materialQualifier) { materialLocale = true; break; }
  }
  if (!materialLocale) return undefined;
  const material: PresentationArgument = { ...nominal, text, normalized: text, i18n: { [locale]: text },
    [argumentPresentation]: { kind: "material-qualifier", noun: nominal.i18n, modifier: labels,
      sourceLocale: locale, source: text } };
  return material;
}

/** Only a complete registered Amount marker may intervene between
 * a selected nominal and its measured quantity. The dose construction
 * owns the marker and determines distribution. */
function amountMarkerStart(parts: Lexeme[], start: number, amount: number): number {
  if (amount > start && key(parts[amount - 1]) === "per-dose") return amount - 1;
  for (let index = start; index < amount; index++) {
    const token = key(parts[index]);
    const prefixes = DOSE_PER_TARGET_NOMINAL_PREFIXES.get(token) ?? DOSE_TOTAL_NOMINAL_PREFIXES.get(token);
    if (prefixes) for (const prefix of prefixes) {
      if (index + prefix.length === amount && prefix.every((word, i) => key(parts[index + i]) === word))
        return index;
    }
  }
  return amount;
}

function quantifiedEntityArgument(
  parts: Lexeme[],
  start: number,
  end: number,
  input: string,
  offset: number,
  role: AdviceArgumentRole,
  options?: ParseOptions,
  selectedNominal?: AdviceArgument,
  selectedQuantity?: AdviceArgument,
  application?: ActionArgumentParseContext
): AdviceArgument | undefined {
  if (end <= start) return undefined;
  const quantity = selectedQuantity ?? parseQuantityArgument(parts, start, end, input, offset, options);
  let entity: AdviceArgument | undefined;
  let materialStart = start, materialEnd = end;
  if (quantity?.span) {
    const quantityStart = partIndexForAbsoluteSourceStart(parts, quantity.span.start, offset);
    const quantityEnd = partIndexAfterAbsoluteSourceEnd(parts, quantity.span.end, offset);
    if (application && selectedQuantity && quantityStart === start + 1 && isPerDoseMarker(key(parts[start]))) {
      const site = measuredDirectSite(application, start, end, true);
      if (site) return site;
    }
    if (quantityStart !== undefined && quantityStart > start) {
      const prefix = quantityStart === start + 1 ? key(parts[start]) : undefined;
      const determinerOnly = prefix !== undefined && INSTRUCTION_NOMINAL_ARTICLES.has(prefix);
      if (!determinerOnly) {
        materialEnd = quantityStart;
        entity = argumentFromParts(parts, start, quantityStart, input, role, options);
      }
    }
    if (!entity && quantityEnd !== undefined && quantityEnd < end) {
      materialStart = instructionQuantityNominalStart(parts, quantityEnd, end);
      entity = argumentFromParts(parts, materialStart, end, input, role, options);
    }
    if (application && selectedQuantity && quantityStart !== undefined && quantityEnd === end &&
        quantityStart > start + 1 && entity && unresolvedObjectArgument(entity)) {
      const marker = amountMarkerStart(parts, start + 1, quantityStart);
      if (marker < quantityStart) {
        const site = argumentFromParts(parts, start, marker, input, undefined, options);
        if (site?.role === AdviceArgumentRole.Site)
          return { ...site, span: rangeFor(parts, start, marker, offset) };
      }
    }
    // The application owns its Amount. An independent anatomical or
    // registered temporal daughter keeps its own role and exact source.
    if (application && selectedQuantity && entity && (entity.role === AdviceArgumentRole.Site ||
        entity.role === AdviceArgumentRole.Time && entity.conceptId) &&
        quantityStart !== undefined && quantityEnd !== undefined) {
      if (quantityStart > start && quantityEnd === end)
        return { ...entity, span: rangeFor(parts, start, quantityStart, offset) };
      if (quantityStart === start && quantityEnd < end &&
          instructionQuantityNominalStart(parts, quantityEnd, end) === quantityEnd)
        return { ...entity, span: rangeFor(parts, quantityEnd, end, offset) };
    }
  } else {
    entity = selectedNominal ?? argumentFromParts(parts, start, end, input, role, options);
  }
  const text = trimSemanticText(sourceFor(parts, start, end, input));
  if ((role === AdviceArgumentRole.Substance || role === AdviceArgumentRole.Material) &&
      materialEnd === materialStart + 2 && !entity?.conceptId && !entity?.coding && !entity?.components?.length)
    entity = modifiedMaterial(parts, materialStart, materialEnd, input, options) ?? entity;
  if (!entity && !quantity) return undefined;
  if (application && entity && unresolvedObjectArgument(entity) && materialStart < materialEnd)
    entity = selectDeterminedAdviceObject(application, entity, materialStart, materialEnd, true);
  const sourceEntityText = entity?.text;
  const result: AdviceArgument = entity ? { ...entity } : {
    role,
    text,
    normalized: quantity?.quantity?.unit ?? text.toLowerCase()
  };
  // A separately supplied locale label owns its realization. Stock concept
  // labels still allow the provider to retain the selected authored alias.
  const sourceLocale = sourceEntityText ? inferMedicationLocale(sourceEntityText) : undefined;
  const selectedLabel = sourceLocale ? result.i18n?.[sourceLocale] : undefined;
  const stockLabel = sourceLocale && result.conceptId
    ? getMedicationInstructionConcept(result.conceptId)?.i18n?.[sourceLocale] : undefined;
  if (sourceEntityText && (!result.conceptId || !selectedLabel || selectedLabel === stockLabel)) {
    const i18n = withMedicationSourceI18n(sourceEntityText, result.i18n);
    if (i18n !== result.i18n) result.i18n = i18n;
  }
  // A selected Material retains its declared role when the governor
  // supplies Substance only as the default for an untyped medium.
  if (role !== AdviceArgumentRole.Substance || !nativeDeclaredMaterial(result)) result.role = role;
  result.text = text;
  if (quantity?.quantity) result.quantity = quantity.quantity;
  const first = parts[start];
  const last = parts[end - 1];
  if (first && last) result.span = { start: offset + first.sourceStart, end: offset + last.sourceEnd };
  return result;
}

/** A measured nominal owns its quantity; a bare quantity remains the head Amount. */
function nominalAccompanimentArgument(
  parts: Lexeme[], start: number, end: number, input: string, offset: number,
  relation: AdviceRelation | undefined, options?: ParseOptions, duration?: AdviceArgument, openNominal = false
): AdviceArgument | undefined {
  if (!relationHasSemanticClass(relation, "accompaniment")) return undefined;
  const durationStart = duration?.span
    ? partIndexForAbsoluteSourceStart(parts, duration.span.start, offset) : undefined;
  // The selected duration is a separate daughter, not part of the material nominal.
  if (durationStart !== undefined && start <= durationStart && durationStart < end) end = durationStart;
  // WITH on a dependent Repeat licenses an open Object as well
  // as a known medium. The governor alone supplies no type.
  const nominal = argumentFromParts(parts, start, end, input, openNominal ? undefined : AdviceArgumentRole.Substance, options);
  const companion = quantifiedEntityArgument(parts, start, end, input, offset,
    nominal?.role ?? AdviceArgumentRole.Substance, options, nominal);
  if (!companion || quantityOnlyInstructionArgument(companion)) return undefined;
  companion.relation = relation;
  return companion;
}

/** The amount-duration valence may use its present measured material as the
 * dose. Site-relation material, excluded material, and instruments keep
 * their own quantities. */
export function doseDefiningAccompaniment(definition: ActionDefinition, argument?: AdviceArgument): boolean {
  return Boolean(definition.definesDose && definition.argumentParser === "amount-duration" &&
    argument?.quantity && argument.relation === AdviceRelation.With &&
    (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material));
}

function trailingTimeArgument(
  parts: Lexeme[],
  start: number,
  end: number,
  input: string,
  options?: ParseOptions, governorIndex = -1, governingRelation?: AdviceRelation, offset = 0
): { start: number; argument: AdviceArgument; coordinatedClock?: boolean; relativeClockList?: boolean } | undefined {
  const bounds = semanticArgumentBounds(parts, start, end);
  start = bounds.start;
  end = bounds.endExclusive;
  let relativeStart: number | undefined;
  for (let index = start; index < end; index += 1) {
    const canonical = parts.slice(index, end).map((part) => key(part));
    const declared = internalArgument(
      canonical.join(" "), trimSemanticText(sourceFor(parts, index, end, input)), options
    );
    if (declared?.role === AdviceArgumentRole.Time) {
      return { start: index, argument: declared,
        coordinatedClock: index === relativeStart && !options?.eventClock?.[EventTiming.Noon] &&
          !!relativeNoonAt(parts, index, end) };
    }
    if (index === start && (declared || isMedicationDoseSlotNominal(canonical, options))) return undefined;
    // The recurring head and its complete registered Event are one Time
    // daughter; the head must not remain in the preceding opaque Object.
    const recurringEvent = !declared && EVERY_INTERVAL_TOKENS.has(canonical[0]) &&
      !EVENT_PREPOSITIONS.has(canonical[0]) ? resolveEventTimingExpression(canonical, 1) : undefined;
    if (recurringEvent && 1 + recurringEvent.length === canonical.length) return {
      start: index, argument: { role: AdviceArgumentRole.Time,
        text: trimSemanticText(sourceFor(parts, index, end, input)), normalized: recurringEvent.timing,
        span: rangeFor(parts, index, end, offset) }
    };
    const governor = governorIndex >= start && governorIndex < index &&
      parts.slice(governorIndex + 1, index).every(part => EVENT_ARTICLE_TOKENS.has(key(part)))
      ? governingRelation : undefined;
    // Close a governed clock list as one Time before a suffix clock
    // can leave its first member and connector inside the Object.
    if (!declared && governor !== undefined && relationHasGrammarFeature(governor, "timeComplement") &&
        canonical.some(word => isClockListSeparator(word) || coordinationConnectorKind(word) === "disjunction")) {
      const clocks = referenceClocksAt(parts, index, input, offset, options, end);
      if (clocks?.extent === end && clocks.args.length === 1)
        return { start: index, argument: clocks.args[0],
          relativeClockList: governor === AdviceRelation.Before || governor === AdviceRelation.After };
      if (relationHasGrammarFeature(governor, "activityFallback")) relativeStart = clocks?.relativeStart;
    }
    // A complete clock at the second governor can precede a separately
    // governed Duration. Let both temporal daughters bind on the Action
    // instead of consuming the entire tail as the preceding Object.
    if (index === relativeStart) {
      const point = parseClockAt(parts, index);
      const after = point && index + point.tokens.length;
      if (point && after && after < end && actionArgumentRelation(key(parts[after])) === AdviceRelation.For) {
        const course = durationArgumentAt(parts, after, end, input, offset);
        if (course?.quantity && course.span?.end === offset + parts[end - 1].sourceEnd)
          return { start: index, coordinatedClock: true,
            argument: clockTimeArgument(parts, index, after, input, point.value) };
      }
    }
    const time = timeArgumentFromParts(parts, index, end, input, true, options, true, governor);
    if (time) return { start: index, coordinatedClock: relativeStart !== undefined && index >= relativeStart &&
      (isClockTimeArgument(time) || !options?.eventClock?.[EventTiming.Noon] && !!relativeNoonAt(parts, index, end)),
      argument: time.quantity
      ? { ...time, span: rangeFor(parts, index, end, offset) } : time };
  }
  return undefined;
}

const OBJECT_TIME_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  // A configured event and a numeric clock can form one authored choice,
  // but the named event is not a fixed civil clock. Keep both governors
  // and their connector in the same Time, separate from the direct Object.
  if (c.options?.eventClock?.[EventTiming.Noon] && !c.amount && c.relIndex > c.argumentStart &&
      (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After)) {
    const end = semanticArgumentBounds(c.parts, c.relIndex, c.segmentEnd).endExclusive;
    const choice = relativeNoonAt(c.parts, c.relIndex + 1, end) ?? relativeNoonAt(c.parts, end - 1, end);
    if (choice?.choiceStart === c.relIndex && choice.choiceEnd === end) {
      const object = argumentFromParts(c.parts, c.argumentStart, c.relIndex, c.input, AdviceArgumentRole.Object, c.options);
      if (object) return { args: [object, { role: AdviceArgumentRole.Time, authoredPhrase: true,
        span: rangeFor(c.parts, c.relIndex, end, c.offset), text: sourceFor(c.parts, c.relIndex, end, c.input) }],
        ownsFrameRelation: true, tailRelationIndex: -1 };
    }
  }
  // A relation inside a duration range links its endpoints. The
  // complete measure precedes the actual relative clock governor.
  const durationEnd = c.duration?.span && !c.duration.relation
    ? partIndexAfterAbsoluteSourceEnd(c.parts, c.duration.span.end, c.offset) : undefined;
  const governor = durationEnd !== undefined && durationEnd < c.segmentEnd && c.duration?.span &&
    c.relIndex >= c.argumentStart && c.relIndex < durationEnd &&
    c.parts[c.relIndex].sourceStart + c.offset >= c.duration.span.start ? durationEnd : c.relIndex;
  let time = trailingTimeArgument(c.parts, c.argumentStart, c.segmentEnd, c.input, c.options,
    governor, governor === c.relIndex ? c.relation : actionArgumentRelation(key(c.parts[governor])), c.offset);
  let completeMeasuredTime = false;
  let clockStart = time?.coordinatedClock && !c.amount && governor > c.argumentStart ? governor : undefined;
  let elapsed: AdviceArgument | undefined;
  if (time && !time.argument.quantity && c.duration?.span) {
    const measuredRelationIndex = partIndexAfterAbsoluteSourceEnd(c.parts, c.duration.span.end, c.offset);
    const relationToken = measuredRelationIndex === undefined ? undefined : c.parts[measuredRelationIndex];
    const measuredRelation = relationToken ? actionArgumentRelation(key(relationToken)) : undefined;
    const start = partIndexForAbsoluteSourceStart(c.parts, c.duration.span.start, c.offset);
    // A measure immediately before the first Clock governor stays outside
    // the lexical Object. The coordinated clock daughters distribute it
    // across bare complements and stop at a new governor.
    if ((clockStart !== undefined || time.relativeClockList && !c.amount) &&
        measuredRelationIndex === governor &&
        !c.duration.relation && start !== undefined && start > c.argumentStart) {
      clockStart = start;
    } else if (start === undefined || clockStart !== undefined && start <= clockStart) clockStart = undefined;
    const event = timeArgumentFromParts(c.parts, time.start, c.segmentEnd, c.input, true, c.options);
    if (measuredRelationIndex !== undefined && measuredRelationIndex < time.start &&
        (measuredRelation === AdviceRelation.Before || measuredRelation === AdviceRelation.After) &&
        c.parts.slice(measuredRelationIndex + 1, time.start).every(part => EVENT_ARTICLE_TOKENS.has(key(part))) &&
        (time.argument.conceptId || event) && start !== undefined && start >= c.argumentStart) {
      // An already governed Duration is a separate argument. Only an unbound
      // measure can become the displacement of the following Time.
      elapsed = c.duration.relation ? c.duration : undefined;
      const valueStart = elapsed ? time.start : start;
      const text = sourceFor(c.parts, valueStart, c.segmentEnd, c.input);
      const span = rangeFor(c.parts, valueStart, c.segmentEnd, c.offset);
      time = { start, argument: elapsed
        ? { ...time.argument, relation: measuredRelation, span }
        : c.duration.quantity
        ? { ...time.argument, relation: measuredRelation, quantity: c.duration.quantity,
            ...(event ? { normalized: event.normalized } : {}), text, span }
        // Advice quantities have one unit. A mixed-unit range retains its whole
        // authored Time instead of assigning either endpoint to that one unit.
        : { role: AdviceArgumentRole.Time, relation: measuredRelation, text, span } };
      completeMeasuredTime = true;
    }
  }
  if (!time && c.relIndex >= c.argumentStart && c.duration?.quantity && c.duration.span &&
      (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After)) {
    const bounds = semanticArgumentBounds(c.parts, c.relIndex + 1, c.relationTargetEnd);
    const first = c.parts[bounds.start], last = c.parts[bounds.endExclusive - 1];
    const text = sourceFor(c.parts, bounds.start, bounds.endExclusive, c.input);
    // A complete measured relative time belongs to this procedure's Time
    // daughter. Exact caller nominals still precede the shared duration grammar.
    if (first && last && !resolveMedicationInstructionConcept(text, c.options) &&
        c.duration.span.start === c.offset + first.sourceStart && c.duration.span.end === c.offset + last.sourceEnd)
      time = { start: bounds.start, argument: { ...c.duration, role: AdviceArgumentRole.Time, relation: c.relation } };
  }
  // A governed Duration can close the Object only when it owns the
  // complete terminal span. Relative measurements remain one Time.
  const terminalDuration = !time && c.relIndex >= c.argumentStart && c.relation === AdviceRelation.For &&
    c.duration?.relation === c.relation && c.duration.span &&
    c.duration.span.start === c.offset + c.parts[c.relIndex].sourceStart &&
    c.duration.span.end === c.offset + c.parts[c.segmentEnd - 1].sourceEnd ? c.duration : undefined;
  const timeRelation = time && c.relIndex >= c.argumentStart && c.relIndex < time.start &&
    relationHasGrammarFeature(c.relation, "timeComplement") &&
    c.parts.slice(c.relIndex + 1, time.start).every(part => EVENT_ARTICLE_TOKENS.has(key(part)));
  // Independently governed Clock daughters close on the selected Action.
  // Their connector and governors cannot be absorbed by its direct Object.
  const objectEnd = Math.min(c.separableParticleIndex ?? c.segmentEnd,
    clockStart ?? (timeRelation || terminalDuration ? c.relIndex : time?.start ?? c.segmentEnd));
  const object = objectEnd > c.argumentStart
    ? argumentFromParts(c.parts, c.argumentStart, objectEnd, c.input, AdviceArgumentRole.Object, c.options)
    : undefined;
  // A compound application head can select a locative followed by its
  // own Time. Only a resolved Site displaces the opaque Object reading.
  if (c.definition.applicationVerb && !c.amount && time && object && unresolvedObjectArgument(object) &&
      c.relIndex === c.argumentStart && relationHasSemanticClass(c.relation, "locative")) {
    const application = DEFAULT_ACTION_ARGUMENT_PARSER(c);
    if (application.args.some(a => a.role === AdviceArgumentRole.Site && (a.conceptId || a.coding?.code)))
      return application;
  }
  if (clockStart !== undefined && object)
    return { args: [object], semanticEnd: objectEnd, ownsFrameRelation: true, tailRelationIndex: -1 };
  // The selected Amount owns this whole nominal. Keep complete registered
  // objects and any additional target wording; only its untyped copy is empty.
  const amountOnly = object?.role === AdviceArgumentRole.Object && !object.conceptId &&
    !object.coding && !object.codings?.length && !object.i18n && c.amount?.quantity && c.amount.span &&
    c.amount.span.start === c.offset + c.parts[c.argumentStart]?.sourceStart &&
    c.amount.span.end === c.offset + c.parts[objectEnd - 1]?.sourceEnd;
  return { args: parsedArgs(amountOnly ? undefined : object, elapsed ?? terminalDuration,
    time && timeRelation ? { ...time.argument, relation: c.relation } : time?.argument
  ), ...(terminalDuration ? { ownsFrameRelation: true as const, tailRelationIndex: -1 } : completeMeasuredTime ? {
    ...(c.relIndex >= time!.start && c.offset + c.parts[c.relIndex].sourceEnd <= c.duration!.span!.end
      ? { ownsFrameRelation: true as const } : {}), tailRelationIndex: -1
  } : {}) };
};

/** A complete registered Amount prefix selects the following nominal. */
function qualitativeAmountPrefix(
  parts: Lexeme[], start: number, prefixEnd: number, end: number,
  input: string, offset: number, definition: ActionDefinition, options?: ParseOptions
): { amount: AdviceArgument; nominalStart: number } | undefined {
  const concepts = definition.argumentParserConfig?.secondaryConcepts;
  if (!concepts?.length) return undefined;
  for (let limit = prefixEnd; limit > start; limit -= 1) {
    const text = sourceFor(parts, start, limit, input);
    const declared = internalArgument(parts.slice(start, limit).map(key).join(" "), text, options);
    if (declared?.role !== AdviceArgumentRole.Amount || !declared.conceptId ||
        concepts.indexOf(declared.conceptId) < 0) continue;
    return {
      amount: { ...declared, span: rangeFor(parts, start, limit, offset) },
      nominalStart: instructionQuantityNominalStart(parts, limit, end)
    };
  }
  return undefined;
}

function mixNominalTail(
  c: ActionArgumentParseContext, index: number, end: number, relation: AdviceRelation | undefined
): boolean | AdviceArgument {
  if (relationHasSemanticClass(relation, "locative")) return true;
  if (!relationHasSemanticClass(relation, "accompaniment") &&
      !relationHasGrammarFeature(relation, "accompanimentComplement")) return false;
  const companion = nominalAccompanimentArgument(c.parts, index + 1, end,
    c.input, c.offset, relation, c.options);
  // A separately measured daughter owns its amount. An unmeasured nominal
  // complement remains part of the authored material, such as water with saline.
  return companion?.quantity ? companion : false;
}

/** Both registered substances and source-backed vehicles own the same
 * bounded temporal and nominal daughters after their material complement. */
function finishMixArguments(
  c: ActionArgumentParseContext, args: AdviceArgument[],
  materialTailIndex: number, materialTailEnd: number,
  materialTailRelation: AdviceRelation | undefined,
  temporalTail: boolean | AdviceArgument[] | undefined, nominalTail: boolean | AdviceArgument
): ParsedActionArguments {
  const { parts, segmentEnd, input, offset, options } = c;
  let tailRelationIndex = temporalTail ? materialTailIndex : undefined;
  let targetIndex = nominalTail || temporalTail ? materialTailIndex : -1;
  let targetEnd = materialTailEnd;
  let targetRelation = materialTailRelation;
  while (targetIndex >= 0 && targetIndex + 1 < targetEnd) {
    let alternativeTime = false;
    // An overt relation after OR belongs to the same declared Time choice.
    while (targetEnd < segmentEnd &&
        coordinationConnectorKind(key(parts[targetEnd - 1])) === "disjunction" &&
        relationHasGrammarFeature(actionArgumentRelation(key(parts[targetEnd])), "timeComplement")) {
      alternativeTime = true;
      const next = relationIndex(parts, targetEnd + 1, segmentEnd, options);
      targetEnd = next >= 0 ? next : segmentEnd;
    }
    // A final temporal daughter retains the ordinary activity/event handoff.
    // Earlier clocks stay bounded so a later location cannot alter their time.
    if (targetEnd >= segmentEnd && (relationHasSemanticClass(targetRelation, "temporal") ||
        targetIndex === materialTailIndex && temporalTail)) {
      tailRelationIndex = targetIndex;
      break;
    }
    const times = !alternativeTime && targetIndex === materialTailIndex && Array.isArray(temporalTail) ? temporalTail
      : relationHasGrammarFeature(targetRelation, "timeComplement")
        ? timeArgumentsFromParts(parts, targetIndex + 1, targetEnd,
            input, offset, targetRelation, targetEnd, options) : undefined;
    if (times) {
      for (const time of times) pushArgument(args, {
        ...time, relation: time.relation ?? targetRelation,
        span: time.span ?? rangeFor(parts, targetIndex + 1, targetEnd, offset)
      });
    } else if (relationHasSemanticClass(targetRelation, "locative")) {
      const nominal = argumentFromParts(parts, targetIndex + 1, targetEnd, input, undefined, options);
      const companion = nominal && quantifiedEntityArgument(parts, targetIndex + 1, targetEnd,
        input, offset, nominal.role, options, nominal);
      if (companion) companion.relation = targetRelation;
      pushArgument(args, companion);
    } else {
      const companion = targetIndex === materialTailIndex && typeof nominalTail === "object" ? nominalTail
        : nominalAccompanimentArgument(parts, targetIndex + 1, targetEnd,
            input, offset, targetRelation, options);
      if (!companion) {
        tailRelationIndex = targetIndex;
        break;
      }
      pushArgument(args, companion);
    }
    tailRelationIndex = -1;
    if (targetEnd >= segmentEnd) break;
    targetIndex = targetEnd;
    targetRelation = actionArgumentRelation(key(parts[targetIndex]));
    if (!targetRelation || relationHasGrammarFeature(targetRelation, "conditionalTail")) {
      tailRelationIndex = targetIndex;
      break;
    }
    const next = relationIndex(parts, targetIndex + 1, segmentEnd, options);
    targetEnd = next >= 0 ? next : segmentEnd;
  }
  // A measured Theme already owns the mixture's packet or stock quantity.
  // Its later selected administration can reuse that nominal without adding
  // a second local Amount to the same source.
  return { args, tailRelationIndex,
    ownsAmount: !c.definition.definesDose && args.some(argument =>
      argument.role === AdviceArgumentRole.Theme && argument.quantity) ? true : undefined };
}

/** A medication Amount and medium, or a measured accompaniment, can
 * complete the nominal before a separately licensed Course. Local procedure
 * durations and complete registered nominals retain their own selection. */
function governedCourseDurationStart(
  c: ActionArgumentParseContext, accompaniment?: AdviceArgument
): number | undefined {
  const { definition, parts, duration, segmentEnd, input, offset, options, relIndex } = c;
  const unit = duration?.quantity?.unit;
  if (!definition.definesDose || c.polarity === AdvicePolarity.Negate ||
      !duration?.span || duration.relation !== AdviceRelation.For || !unit ||
      !COURSE_DURATION_UNITS.has(unit) || shortProcedureDurationUnit(unit) ||
      duration.span.end !== offset + parts[segmentEnd - 1]?.sourceEnd) return undefined;
  const start = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
  if (start === undefined || start !== c.relationTargetEnd || start <= relIndex + 1) return undefined;
  if (accompaniment) {
    if (!accompaniment.quantity || accompaniment.relation !== AdviceRelation.With ||
        accompaniment.role !== AdviceArgumentRole.Substance && accompaniment.role !== AdviceArgumentRole.Material ||
        !accompaniment.span || accompaniment.span.start !== offset + parts[relIndex + 1].sourceStart ||
        accompaniment.span.end !== offset + parts[start - 1].sourceEnd) return undefined;
  } else if (!doseHeadCoversPrefix(c, relIndex)) return undefined;
  const whole = argumentFromParts(parts, relIndex + 1, segmentEnd, input, undefined, options);
  return whole?.conceptId || whole?.coding?.code || whole?.components?.length ? undefined : start;
}

const MIX_SUBSTANCE_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const courseStart = governedCourseDurationStart(c);
  const selected = courseStart === undefined ? c : { ...c, segmentEnd: courseStart, duration: undefined };
  const parsed = mixSubstanceArguments(selected);
  if (courseStart !== undefined) parsed.semanticEnd = courseStart;
  return parsed;
};

function mixSubstanceArguments(c: ActionArgumentParseContext): ParsedActionArguments {
  const { definition, parts, argumentStart, segmentEnd, input, offset, options, relIndex } = c;
  const tailRelation = c.relationTargetEnd < segmentEnd
    ? actionArgumentRelation(key(parts[c.relationTargetEnd])) : undefined;
  const followingTailIndex = c.relationTargetEnd < segmentEnd
    ? relationIndex(parts, c.relationTargetEnd + 1, segmentEnd, options) : -1;
  const tailEnd = followingTailIndex >= 0 ? followingTailIndex : segmentEnd;
  const selectedTemporalTail = c.relationTargetEnd < segmentEnd &&
    (relationHasSemanticClass(tailRelation, "temporal") ||
      relationHasGrammarFeature(tailRelation, "timeComplement") &&
        timeArgumentsFromParts(parts, c.relationTargetEnd + 1, tailEnd,
          input, offset, tailRelation, tailEnd, options));
  const selectedNominalTail = mixNominalTail(c, c.relationTargetEnd, tailEnd, tailRelation);
  let materialEnd = selectedTemporalTail ? c.relationTargetEnd : segmentEnd;
  const absolutePrimary = configuredConceptIndex(
    parts, argumentStart, materialEnd, definition.argumentParserConfig?.primaryConcepts);
  if (absolutePrimary < 0) {
    if (selectedNominalTail) materialEnd = c.relationTargetEnd;
    // A syntactically licensed WITH complement does not require a known food
    // or vehicle concept. Keep an uncoded material noun fully source-backed;
    // a recognized instrument/object retains its own role, not a fabricated
    // Substance identity. The renderer receives this explicit valence too.
    const times = relIndex >= argumentStart && relationHasGrammarFeature(c.relation, "timeComplement")
      ? timeArgumentsFromParts(parts, relIndex + 1, materialEnd, input, offset,
          c.relation, materialEnd, options) : undefined;
    if (relIndex >= argumentStart && relIndex + 1 < materialEnd &&
        (times || relationHasGrammarFeature(c.relation, "accompanimentComplement") ||
          relationHasSemanticClass(c.relation, "accompaniment") ||
          relationHasSemanticClass(c.relation, "locative"))) {
      const args: AdviceArgument[] = [];
      const themeEnd = preparationNominalEnd(c, relIndex);
      if (themeEnd > argumentStart) {
        const typed = argumentFromParts(
          parts, argumentStart, themeEnd, input, AdviceArgumentRole.Theme, options
        );
        pushArgument(args, quantifiedEntityArgument(
          parts, argumentStart, themeEnd, input, offset,
          typed?.conceptId ? typed.role : AdviceArgumentRole.Theme, options
        ));
      }
      // The shared Time owner has precedence over an untyped material fallback.
      if (times) for (const time of times) pushArgument(args, time);
      else {
        const nominal = argumentFromParts(parts, relIndex + 1, materialEnd, input, undefined, options);
        // This valence selects a medium. New substance coding enriches that
        // Material without replacing its role; registered instruments stay typed.
        const role = nominal?.conceptId && nominal.role !== AdviceArgumentRole.Substance
          ? nominal.role : AdviceArgumentRole.Material;
        const companion = c.measuredCompanions ?? quantifiedEntityArgument(
          parts, relIndex + 1, materialEnd, input, offset, role, options);
        if (companion) companion.relation = c.relation;
        pushArgument(args, companion);
      }
      return selectedTemporalTail || selectedNominalTail
        ? finishMixArguments(c, args, c.relationTargetEnd, tailEnd, tailRelation,
            selectedTemporalTail, selectedNominalTail)
        : { args, ownsAmount: !definition.definesDose && args.some(argument =>
            argument.role === AdviceArgumentRole.Theme && argument.quantity) ? true : undefined };
    }
    const nominal = argumentFromParts(parts, argumentStart, materialEnd, input, undefined, options);
    // A measured preparation with no vehicle still takes the same actual
    // Event after its complete Amount. The untyped direct nominal cannot
    // swallow either daughter; an authored typed compound still wins.
    if (definition.definesDose && c.amount?.quantity?.unit && c.amount.span &&
        nominal?.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(nominal)) {
      const end = partIndexAfterAbsoluteSourceEnd(parts, c.amount.span.end, offset);
      if (end !== undefined && end < materialEnd && doseHeadCoversPrefix(c, end)) {
        const event = recurringEventAt(parts, end, materialEnd, input, offset, options, true);
        if (event && (event.end === materialEnd || isExplicitPrnClauseLead(parts, event.end)))
          return { args: event.args, semanticEnd: event.end };
      }
    }
    return { args: parsedArgs(nominal) };
  }

  let materialRelationIndex = relIndex;
  let materialTargetEnd = c.relationTargetEnd;
  let materialRelation = relIndex >= argumentStart && relIndex < absolutePrimary ? c.relation : undefined;
  let precedingLocations: AdviceArgument[] | undefined;
  // The relation enclosing the selected material owns its amount. Earlier
  // locations remain separate constituents, not part of the vehicle nominal.
  while (materialRelationIndex >= argumentStart && materialTargetEnd < absolutePrimary &&
      (relationHasSemanticClass(materialRelation, "locative") ||
       relationHasSemanticClass(materialRelation, "temporal"))) {
    const nextRelation = actionArgumentRelation(key(parts[materialTargetEnd]));
    if (!relationHasGrammarFeature(nextRelation, "accompanimentComplement") &&
        !relationHasSemanticClass(nextRelation, "accompaniment") &&
        !relationHasSemanticClass(nextRelation, "locative")) break;
    const times = relationHasGrammarFeature(materialRelation, "timeComplement")
      ? timeArgumentsFromParts(parts, materialRelationIndex + 1, materialTargetEnd,
          input, offset, materialRelation, materialTargetEnd, options) : undefined;
    if (times) {
      for (const time of times) pushArgument(precedingLocations ??= [], {
        ...time, relation: time.relation ?? materialRelation,
        span: time.span ?? rangeFor(parts, materialRelationIndex + 1, materialTargetEnd, offset)
      });
    } else {
      const nominal = argumentFromParts(parts, materialRelationIndex + 1, materialTargetEnd, input, undefined, options);
      const companion = nominal && quantifiedEntityArgument(parts, materialRelationIndex + 1, materialTargetEnd,
        input, offset, nominal.role, options, nominal);
      if (!companion) break;
      companion.relation = materialRelation;
      pushArgument(precedingLocations ??= [], companion);
    }
    materialRelationIndex = materialTargetEnd;
    materialRelation = nextRelation;
    const next = relationIndex(parts, materialRelationIndex + 1, segmentEnd, options);
    materialTargetEnd = next >= 0 ? next : segmentEnd;
  }
  const materialTailIndex = relIndex > absolutePrimary ? relIndex
    : materialTargetEnd < segmentEnd ? materialTargetEnd : -1;
  const materialTailRelation = materialTailIndex >= 0
    ? actionArgumentRelation(key(parts[materialTailIndex])) : undefined;
  const materialTailNextIndex = materialTailIndex === c.relationTargetEnd ? followingTailIndex
    : materialTailIndex >= 0 ? relationIndex(parts, materialTailIndex + 1, segmentEnd, options) : -1;
  const materialTailEnd = materialTailNextIndex >= 0 ? materialTailNextIndex : segmentEnd;
  const temporalTail = materialTailIndex === c.relationTargetEnd ? selectedTemporalTail
    : relationHasSemanticClass(materialTailRelation, "temporal") ||
    relationHasGrammarFeature(materialTailRelation, "timeComplement") &&
      timeArgumentsFromParts(parts, materialTailIndex + 1, materialTailEnd,
        input, offset, materialTailRelation, materialTailEnd, options);
  const nominalTail = materialTailIndex === c.relationTargetEnd
    ? selectedNominalTail : mixNominalTail(c, materialTailIndex, materialTailEnd, materialTailRelation);
  if (materialTailIndex >= 0 && (nominalTail || temporalTail)) materialEnd = materialTailIndex;

  const secondaryIndex = configuredConceptIndex(
    parts, argumentStart, materialEnd, definition.argumentParserConfig?.secondaryConcepts);
  const secondaryPart = parts[secondaryIndex];
  let secondary = secondaryPart
    ? internalArgument(key(secondaryPart), secondaryPart.sourceText ?? secondaryPart.original, options) : undefined;
  const materialStart = materialRelation ? materialRelationIndex + 1 : argumentStart;
  // An adjacent measured vehicle is one Substance nominal. The mixture
  // cannot promote that already selected quantity to the medication Amount.
  const measuredVehicle = !materialRelation && doseHeadCoversPrefix(c, absolutePrimary);
  const originalSubstanceStart = materialRelation ? materialRelationIndex + 1
    : measuredVehicle ? argumentStart : absolutePrimary;
  const completeSuffix = secondary?.role === AdviceArgumentRole.Amount && secondaryIndex > absolutePrimary &&
    secondaryIndex + 1 === semanticArgumentBounds(parts, originalSubstanceStart, materialEnd).endExclusive;
  let substanceEnd = completeSuffix ? secondaryIndex : materialEnd;
  let substance = c.measuredCompanions ?? quantifiedEntityArgument(
    parts, originalSubstanceStart, substanceEnd, input, offset, AdviceArgumentRole.Substance, options);
  // Keep the registered vehicle intact. Only a complete nominal followed
  // by its own lexical Manner licenses distinct, non-overlapping spans.
  // A postnominal measurement can finish the vehicle before the modifier.
  let finalManner: AdviceArgument | undefined;
  if (!completeSuffix && absolutePrimary + 1 < substanceEnd && !substance?.components?.length) {
    const tail = terminalMannerArgument(parts, absolutePrimary + 1, substanceEnd, input, offset, options);
    if (tail?.argument.conceptId) {
      const quantity = substance?.quantity && parseQuantityArgument(
        parts, originalSubstanceStart, substanceEnd, input, offset, options);
      if (!substance?.conceptId && !substance?.coding?.code ||
          quantity?.span?.end === offset + parts[tail.start - 1].sourceEnd) {
        const vehicle = quantifiedEntityArgument(parts, originalSubstanceStart, tail.start,
          input, offset, AdviceArgumentRole.Substance, options, undefined, quantity);
        if (vehicle?.conceptId || vehicle?.coding?.code) {
          substance = vehicle;
          substanceEnd = tail.start;
          finalManner = tail.argument;
        }
      }
    }
  }
  // A selected measured nominal already owns its quantity and needs no lookup.
  const prefix = substance?.quantity ? undefined : qualitativeAmountPrefix(
    parts, materialStart, absolutePrimary, materialEnd, input, offset, definition, options);
  const prefixNominalStart = prefix?.nominalStart;
  if (prefix) secondary = prefix.amount;
  const args: AdviceArgument[] = [];
  const split = materialRelation ? preparationNominalEnd(c, relIndex) : measuredVehicle || prefixNominalStart !== undefined ? argumentStart : absolutePrimary;
  if (split > argumentStart) {
    const time = trailingTimeArgument(parts, argumentStart, split, input, options);
    const themeEnd = time?.start ?? split;
    // An overt Manner before the measured Theme retains its own
    // registered identity. It cannot be the item being measured.
    let themeStart = argumentStart;
    if (c.amount?.span && c.amount.span.start > offset + parts[argumentStart].sourceStart &&
        c.amount.span.end === offset + parts[themeEnd - 1].sourceEnd) {
      const quantityStart = partIndexForAbsoluteSourceStart(parts, c.amount.span.start, offset);
      const manner = quantityStart !== undefined && terminalMannerArgument(
        parts, argumentStart, quantityStart, input, offset, options);
      if (quantityStart !== undefined && manner && manner.start === argumentStart && manner.argument.conceptId) {
        pushArgument(args, manner.argument);
        themeStart = quantityStart;
      }
    }
    const typed = argumentFromParts(
      parts, themeStart, themeEnd, input, AdviceArgumentRole.Theme, options
    );
    pushArgument(args, quantifiedEntityArgument(
      parts, themeStart, themeEnd, input, offset,
      typed?.conceptId ? typed.role : AdviceArgumentRole.Theme, options
    ));
    if (time) pushArgument(args, { ...time.argument, span: rangeFor(parts, time.start, split, offset) });
  }

  if (secondary && materialRelation && (prefixNominalStart !== undefined || completeSuffix))
    secondary.relation = materialRelation;
  if (prefixNominalStart !== undefined && prefixNominalStart !== originalSubstanceStart) {
    substance = quantifiedEntityArgument(
      parts, prefixNominalStart, substanceEnd, input, offset, AdviceArgumentRole.Substance, options);
  }
  if (substance && relIndex >= argumentStart && (materialRelation || !(nominalTail || temporalTail)))
    substance.relation = materialRelation ?? c.relation;
  // A complete selected composition is not an unresolved single substance.
  // Its alternatives retain both daughter identities and their authored OR;
  // an unknown coordination likewise cannot borrow one member's whole code.
  const unresolvedSingleSubstance = substance?.conceptId === undefined &&
    !substance?.coding?.code && !substance?.components?.length &&
    argumentCoordinationMembers(parts, prefixNominalStart ?? originalSubstanceStart, substanceEnd).length < 2;
  if (unresolvedSingleSubstance) {
    const primary = argumentFromParts(
      parts, absolutePrimary, absolutePrimary + 1, input, AdviceArgumentRole.Substance, options);
    if (primary) {
      primary.text = substance?.text ?? primary.text;
      // The selected whole nominal owns its wording. Recognizing a contained
      // head supplies coding, not a translation of its unrecognized qualifiers.
      if (substance) {
        primary.normalized = substance.normalized;
        primary.i18n = substance.i18n;
      }
      primary.quantity = substance?.quantity;
      primary.span = substance?.span ?? primary.span;
      primary.relation = substance?.relation;
      substance = primary;
    }
  }
  if (secondary && substance && (prefix || completeSuffix)) selectQualifiedMaterial(secondary, substance);
  pushArgument(args, substance);

  pushArgument(args, secondary);
  pushArgument(args, finalManner);
  if (precedingLocations) for (const location of precedingLocations) pushArgument(args, location);
  const parsed = finishMixArguments(c, args, materialTailIndex, materialTailEnd, materialTailRelation, temporalTail, nominalTail);
  if (measuredVehicle) parsed.ownsAmount = true;
  return parsed;
}
function medicationCourseTargetFromParts(
  parts: Lexeme[], start: number, end: number, input: string, offset: number, options?: ParseOptions
): AdviceArgument | undefined {
  const bounds = semanticArgumentBounds(parts, start, end);
  if (bounds.start >= bounds.endExclusive) return undefined;
  const text = sourceFor(parts, bounds.start, bounds.endExclusive, input);
  const complete = internalArgument(parts.slice(bounds.start, bounds.endExclusive).map(key).join(" "), text, options);
  if (complete && (complete.conceptId === "product" || complete.conceptId === "medication-dose" ||
      complete.conceptId === "medication-administration"))
    return { ...complete, span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) };
  let cursor = bounds.start;
  const administration = internalArgument(key(parts[cursor]), parts[cursor].original, options);
  const activity = administration?.conceptId === "medication-administration" ? administration : undefined;
  if (activity) cursor++;
  while (cursor < bounds.endExclusive && (INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[cursor])) ||
      MEDICATION_OBJECT_MODIFIERS.has(key(parts[cursor])))) cursor++;
  const canonical = parts.slice(cursor, bounds.endExclusive).map(key).join(" ");
  let nominal = cursor < bounds.endExclusive ? internalArgument(canonical, text, options) : undefined;
  if (!nominal && cursor + 1 === bounds.endExclusive && MEDICATION_OBJECT_FILLERS.has(canonical))
    nominal = internalArgument("product", text, options);
  if (nominal?.conceptId !== "product" && nominal?.conceptId !== "medication-dose") return undefined;
  return { ...(activity ?? nominal), text, span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) };
}

const RESULT_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { definition, parts, argumentStart, segmentEnd, input, options } = c;
  // A temporal result boundary is its own typed daughter. "Until finished"
  // must not become an opaque Object containing the word "until".
  const governedResult = c.relIndex >= argumentStart && c.relation === AdviceRelation.Until;
  const resultStart = governedResult ? c.relIndex + 1 : argumentStart;
  const resultEnd = governedResult ? c.relationTargetEnd : segmentEnd;
  const resultIndex = configuredConceptIndex(
    parts, resultStart, resultEnd, definition.argumentParserConfig?.primaryConcepts);
  const retainResultGovernor = (argument: AdviceArgument | undefined): AdviceArgument | undefined => {
    if (argument && governedResult) {
      argument.relation = c.relation;
      const bounds = semanticArgumentBounds(parts, resultStart, resultEnd);
      argument.span = rangeFor(parts, bounds.start, bounds.endExclusive, c.offset);
    }
    return argument;
  };
  let direct: AdviceArgument | undefined;
  if (resultIndex < 0 && definition.applicationVerb) {
    // A licensed application predicate can select a Manner and Site instead
    // of a Result. The same action family still selects an explicit Result
    // ("rub to form foam") through its result complement above.
    let siteStart = resultStart;
    const args: AdviceArgument[] = [];
    const modifierPart = parts[siteStart];
    if (modifierPart) {
      const surface = key(modifierPart);
      const original = modifierPart.sourceText ?? modifierPart.original;
      const declared = internalArgument(surface, original, options);
      if (declared?.role === AdviceArgumentRole.Manner) {
        pushArgument(args, declared);
        siteStart += 1;
      } else {
        const manner = resolveAdviceMannerModifier(surface);
        if (manner) {
          pushArgument(args, {
            role: AdviceArgumentRole.Manner,
            text: original,
            normalized: surface,
            conceptId: manner.lemma.replace(/\s+/g, "_"),
            i18n: { en: surface, ...(manner.i18n ?? {}) },
            span: {
              start: c.offset + modifierPart.sourceStart,
              end: c.offset + modifierPart.sourceEnd
            }
          });
          siteStart += 1;
        }
      }
    }
    function anatomicalObject(start: number, end: number): AdviceArgument | undefined {
      const direct = argumentFromParts(parts, start, end, input, AdviceArgumentRole.Result, options);
      if (direct?.role === AdviceArgumentRole.Site) {
        args.push({ ...direct, span: rangeFor(parts, start, end, c.offset) });
      } else if (direct && !hasAdviceArgumentFacts(direct)) {
        // Preserve complete terminology entries ahead of a shorter analysis.
        const manner = terminalMannerArgument(parts, start + 1, end, input, c.offset, options);
        if (manner) {
          const site = argumentFromParts(parts, start, manner.start, input, undefined, options);
          if (site?.role === AdviceArgumentRole.Site)
            args.push({ ...site, span: rangeFor(parts, start, manner.start, c.offset) }, manner.argument);
        }
      }
      return direct;
    }
    const locative = c.relIndex >= siteStart && c.relIndex < segmentEnd &&
      relationHasSemanticClass(c.relation, "locative");
    if (args.length || locative) {
      const locationStart = locative ? c.relIndex + 1 : siteStart;
      if (locationStart < segmentEnd) {
        const location = argumentFromParts(parts, locationStart, segmentEnd, input, AdviceArgumentRole.Site, options);
        // A locative governor can instead introduce a clock. Keep a
        // registered location intact. Only complete clocks can close the
        // direct anatomical nominal and any final Manner on their left.
        if (locative && location && !hasAdviceArgumentFacts(location) &&
            relationHasGrammarFeature(c.relation, "timeComplement")) {
          const times = timeArgumentsFromParts(parts, locationStart, segmentEnd,
            input, c.offset, c.relation, c.relationTargetEnd, options, true, true);
          if (times?.every(isClockTimeArgument)) {
            if (siteStart < c.relIndex) anatomicalObject(siteStart, c.relIndex);
            if (siteStart === c.relIndex || args.some(arg => arg.role === AdviceArgumentRole.Site))
              return { args: parsedArgs(...args, ...times, c.duration) };
          }
        }
        pushArgument(args, governedActionComplement(location,
          locative ? c.relation : undefined, rangeFor(parts, locationStart, segmentEnd, c.offset)));
      }
      return { args };
    }
    // The direct anatomical nominal can have a final Manner of its own.
    // An independent Until or elapsed complement starts after that nominal.
    const durationStart = c.duration?.span &&
      partIndexForAbsoluteSourceStart(parts, c.duration.span.start, c.offset);
    const end = governedResult ? c.relIndex : durationStart ?? segmentEnd;
    if (end > argumentStart) {
      direct = anatomicalObject(argumentStart, end);
      if (args.length) {
        if (governedResult) pushArgument(args, retainResultGovernor(argumentFromParts(
          parts, resultStart, resultEnd, input, AdviceArgumentRole.Result, options)));
        else if (c.duration?.quantity) args.push(c.duration);
        return { args };
      }
      if (end !== segmentEnd) direct = undefined;
    }
  }
  if (resultIndex < 0) {
    // A quantified Duration and an explicit medication target are separate
    // valence daughters; neither is an opaque procedural Result.
    const args = c.duration?.quantity ? [c.duration] : parsedArgs(retainResultGovernor(direct ?? argumentFromParts(
      parts, resultStart, resultEnd, input, AdviceArgumentRole.Result, options
    )));
    if (definition.semanticClass === "course" && c.duration?.span) {
      const durationStart = partIndexForAbsoluteSourceStart(parts, c.duration.span.start, c.offset);
      if (durationStart !== undefined && durationStart > argumentStart)
        pushArgument(args, medicationCourseTargetFromParts(parts, argumentStart, durationStart, input, c.offset, options));
    }
    return { args };
  }
  const part = parts[resultIndex], result = retainResultGovernor(
    internalArgument(key(part), part.sourceText ?? part.original, options));
  if (result && !result.span) result.span = rangeFor(parts, resultIndex, resultIndex + 1, c.offset);
  return { args: parsedArgs(result) };
};
const SITE_ARGUMENT_PARSER: ActionArgumentParser = (c) => ({
  args: parsedArgs(argumentFromParts(
    c.parts, c.argumentStart, c.segmentEnd, c.input, AdviceArgumentRole.Site, c.options
  ))
});
function resultativeTail(
  parts: Lexeme[], start: number, end: number, input: string, options?: ParseOptions
): { lead: number; argument: AdviceArgument } | undefined {
  for (let index = start; index + 1 < end; index += 1) {
    if (key(parts[index]) !== "do") continue;
    const argument = argumentFromParts(
      parts, index + 1, end, input, AdviceArgumentRole.Result, options
    );
    if (argument?.role === AdviceArgumentRole.Result && argument.conceptId) {
      return { lead: index, argument };
    }
  }
  return undefined;
}

/** A registered Site head can introduce a target even when its
 * anatomical qualifier has no terminology code. */
export function administrationSiteHead(part: Lexeme, options?: ParseOptions): boolean {
  const anchor = key(part);
  if (!SITE_ANCHORS.has(anchor)) return false;
  const head = resolveMedicationInstructionConcept(anchor, options);
  return head?.role === AdviceArgumentRole.Site && !!head.administrationSiteReference;
}

/** A single registered head can incorporate the medium's governor.
 * Its adjacent nominal has the same WITH valence as an overt complement. */
function incorporatesMedium(
  definition: ActionDefinition, parts: Lexeme[], action: number, nominal: number
): boolean {
  const alias = definition.argumentParserConfig?.incorporatedMaterialAlias;
  return !!alias && action + 1 === nominal && parts[action].lower === alias;
}

function incorporatedMedium(
  c: ActionArgumentParseContext, end: number, selected: AdviceArgument | undefined
): AdviceArgument | undefined {
  if (!incorporatesMedium(c.definition, c.parts, c.actionIndex, c.argumentStart)) return undefined;
  const medium = selected?.conceptId || selected?.coding || selected?.components?.length
    ? selected : modifiedMaterial(c.parts, c.argumentStart, end, c.input, c.options) ?? selected;
  if (!medium || medium.role !== AdviceArgumentRole.Substance && !nativeDeclaredMaterial(medium)) return undefined;
  // A composed modifier already carries its language. For a direct noun
  // retain the source only where the caller supplied no preferred label.
  const source = medium === selected ? withMedicationSourceI18n(medium.text, undefined) : undefined;
  const argument = source ? { ...medium, i18n: { ...source, ...medium.i18n } } : medium;
  return governedActionComplement(argument, AdviceRelation.With, rangeFor(c.parts, c.argumentStart, end, c.offset));
}

const LOCATIVE_RELATION_CLASS = ["locative"] as const;
/** A provisional direct Object or an untyped locative may cover two
 * selected daughters. Require a real Site and the whole recurring
 * Event. Never split a registered nominal or a separately measured tail. */
function recurringProcedureSite(
  c: ActionArgumentParseContext, nominal: AdviceArgument | undefined, start: number, end: number
): AdviceArgument[] | undefined {
  if (end - start < 3 || end !== c.segmentEnd || c.duration || !nominal || hasAdviceArgumentFacts(nominal)) return;
  return siteWithTerminalAdjuncts(c.parts, start, end, c.input, c.offset, c.options, undefined, undefined, true);
}

const SITE_RELATION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, options, relIndex, relation } = c;
  const args: AdviceArgument[] = [];
  const resultTail = resultativeTail(parts, argumentStart, segmentEnd, input, options);
  const semanticEnd = resultTail?.lead ?? segmentEnd;
  // A temporal relation without a selected duration stays inside the
  // nominal span. A registered anatomical daughter can select its other sense.
  const cadenceStart = c.interleavedCadence
    ? partIndexForAbsoluteSourceStart(parts, c.interleavedCadence.start, c.offset) : undefined;
  const nominalEnd = Math.min(semanticEnd, relIndex >= 0 ? relIndex : semanticEnd, cadenceStart ?? semanticEnd);
  const lead = c.polarity === AdvicePolarity.Negate && argumentStart + 1 < nominalEnd
    ? key(parts[argumentStart]) : undefined;
  const siteRelation = lead && relationHasGrammarFeature(actionArgumentRelation(lead), "includeDuration")
    ? resolveActionRelationSurface(lead, LOCATIVE_RELATION_CLASS) : undefined;
  const site = relationHasSemanticClass(siteRelation, "locative")
    ? argumentFromParts(parts, argumentStart + 1, nominalEnd, input, undefined, options) : undefined;
  const selectedSite = site?.role === AdviceArgumentRole.Site && (site.conceptId || site.coding?.code);
  if (site && selectedSite) {
    site.relation = siteRelation;
    site.span = rangeFor(parts, argumentStart + 1, nominalEnd, c.offset);
    pushArgument(args, site);
  } else if (relIndex > argumentStart && relIndex < semanticEnd) {
    const localTarget = argumentFromParts(
      parts, argumentStart, nominalEnd, input, AdviceArgumentRole.Site, options);
    const medium = incorporatedMedium(c, nominalEnd, localTarget);
    if (medium) pushArgument(args, medium);
    else if (localTarget?.coding?.code || localTarget?.conceptId) pushArgument(args, localTarget);
    else {
      const nominal = argumentFromParts(parts, argumentStart, nominalEnd, input, undefined, options);
      // The selected Amount owns this exact untyped nominal; complete provider
      // objects and any additional target wording keep their existing priority.
      if (!nominal || !unresolvedObjectArgument(nominal) || !doseHeadCoversPrefix(c, nominalEnd))
        pushArgument(args, nominal && unresolvedObjectArgument(nominal)
          ? selectDeterminedAdviceObject(c, nominal, argumentStart, nominalEnd) : nominal);
    }
  }
  const measure = c.duration;
  const complement = governedProcedureMeasure(c, semanticEnd);
  const direct = complement?.direct, relative = complement?.duration;
  const elapsed = direct && relative ? relative : relIndex >= 0 && relIndex < semanticEnd &&
    ACTION_DURATION_LEAD_TOKENS.has(key(parts[relIndex])) ? measure : undefined;
  if (elapsed) pushArgument(args, elapsed);
  else if (c.accompaniment) pushArgument(args, c.accompaniment);
  else if (c.relationTimes) for (const time of c.relationTimes) pushArgument(args, time);
  else if (relIndex >= 0 && relIndex < semanticEnd) {
    // The actual Time daughters were selected above. With a direct
    // Object, a locative can introduce a second opaque noun. Its
    // preposition alone cannot supply a Time or a coded anatomy.
    const object = args[0]?.role === AdviceArgumentRole.Object || args[0]?.role === AdviceArgumentRole.Theme;
    const role = relationHasGrammarFeature(relation, "activityFallback") &&
      resolveMedicationInstructionAction(key(parts[relIndex + 1]), options)
        ? AdviceArgumentRole.Activity
        : object && !c.duration && relationHasSemanticClass(relation, "locative")
          ? AdviceArgumentRole.Object : preferredRinseRole(relation);
    const end = Math.min(c.relationTargetEnd, semanticEnd);
    const target = argumentFromParts(parts, relIndex + 1, end, input, role, options);
    const selected = relationHasSemanticClass(relation, "locative") &&
      recurringProcedureSite(c, target, relIndex + 1, end);
    if (selected) {
      for (const arg of selected)
        pushArgument(args, arg.role === AdviceArgumentRole.Site ? { ...arg, relation } : arg);
    } else pushArgument(args, governedActionComplement(target, relation, rangeFor(parts, relIndex + 1, end, c.offset)));
  }
  else if (!selectedSite) {
    const durationStart = c.duration?.span
      ? partIndexForAbsoluteSourceStart(parts, c.duration.span.start, c.offset) : undefined;
    const directEnd = durationStart === undefined ? nominalEnd : Math.min(nominalEnd, durationStart);
    let nominal = argumentFromParts(parts, argumentStart, directEnd, input, preferredRinseRole(relation), options);
    // An incorporated material governor selects its own adjacent noun.
    // A declared administration Site head can start a second nominal, but
    // cannot split a complete registered or otherwise qualified material.
    nominal = incorporatedMedium(c, directEnd, nominal) ?? nominal;
    if (incorporatesMedium(c.definition, parts, c.actionIndex, argumentStart) &&
        c.polarity !== AdvicePolarity.Negate &&
        !c.amount && !c.duration && !resultTail && nominal && nominal.role === AdviceArgumentRole.Object &&
        !hasAdviceArgumentFacts(nominal)) {
      for (let index = argumentStart + 1; index + 1 < directEnd; index++) {
        if (!administrationSiteHead(parts[index], options)) continue;
        const medium = argumentFromParts(parts, argumentStart, index, input, undefined, options);
        if (medium && medium.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(medium))
          return { args: [{ ...medium, role: AdviceArgumentRole.Substance, relation: AdviceRelation.With,
            span: rangeFor(parts, argumentStart, index, c.offset) }], semanticEnd: index };
        break;
      }
    }
    if (nominal?.role === AdviceArgumentRole.Object && !c.amount) {
      const selected = recurringProcedureSite(c, nominal, argumentStart, directEnd);
      if (selected) return { args: selected };
    }
    // A complete Site and a terminal Route are separate daughters.
    // Whole configured nominals keep their first match under either polarity.
    if (nominal && unresolvedObjectArgument(nominal)) {
      const { endExclusive: routeEnd } = semanticArgumentBounds(parts, argumentStart, directEnd);
      const routePart = parts[routeEnd - 1];
      if (routeEnd > argumentStart + 1 &&
          (options?.routeMap?.[key(routePart)] || hasRouteMeaning(routePart)) &&
          !internalArgument(key(routePart), routePart.original, options)) {
        const site = argumentFromParts(parts, argumentStart, routeEnd - 1, input, undefined, options);
        if (site?.role === AdviceArgumentRole.Site && (site.coding?.code || site.conceptId))
          nominal = { ...site, span: rangeFor(parts, argumentStart, routeEnd - 1, c.offset) };
      }
    }
    const amountEnd = c.amount?.span
      ? partIndexAfterAbsoluteSourceEnd(parts, c.amount.span.end, c.offset) : undefined;
    if (nominal && unresolvedObjectArgument(nominal) && amountEnd !== undefined && amountEnd < directEnd &&
        c.amount?.span?.start === c.offset + parts[argumentStart]?.sourceStart) {
      // The selected head Amount and its remaining material form one measured
      // nominal. Complete configured objects and anatomical tails keep priority.
      const tailStart = instructionQuantityNominalStart(parts, amountEnd, directEnd);
      const tail = argumentFromParts(parts, tailStart, directEnd, input, AdviceArgumentRole.Substance, options);
      if (tail?.role === AdviceArgumentRole.Substance || tail?.role === AdviceArgumentRole.Material)
        nominal = quantifiedEntityArgument(parts, argumentStart, directEnd, input, c.offset, nominal.role, options) ?? nominal;
    }
    if (!nominal || !unresolvedObjectArgument(nominal) || !doseHeadCoversPrefix(c, directEnd))
      pushArgument(args, nominal && unresolvedObjectArgument(nominal)
        ? selectDeterminedAdviceObject(c, nominal, argumentStart, directEnd) : nominal);
  }
  if (!elapsed && !resultTail && c.accompaniment && !c.interleavedCadence &&
      !c.definition.administrationDurationIntroducers?.length) {
    const courseStart = governedCourseDurationStart(c, c.accompaniment);
    if (courseStart !== undefined) return { args, semanticEnd: courseStart, tailRelationIndex: -1 };
  }
  if (!elapsed) pushArgument(args, relative ?? measure);
  pushArgument(args, resultTail?.argument);
  // A second governor filling the duration slot has no free Activity.
  return complement?.terminal ? { args, tailRelationIndex: -1 } : { args };
};
const DURATION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  if (c.definition.argumentParserConfig?.objectResult) {
    const { parts, argumentStart, segmentEnd, input, options, duration } = c;
    const end = duration?.span
      ? partIndexForAbsoluteSourceStart(parts, duration.span.start, c.offset) : segmentEnd;
    // A state predicates a completed direct noun. A linker or the next
    // directive cannot fill that noun, even for a homographic adjective.
    let stateStart: number | undefined;
    if (end !== undefined) {
      const keyAt = (index: number) => key(parts[index]);
      const local = longestResultStateSuffix(argumentStart + 1, end, keyAt);
      const declared = longestDeclaredResultSuffix(argumentStart + 1, end, keyAt, options);
      stateStart = local === undefined ? declared : declared === undefined ? local : Math.min(local, declared);
    }
    if (end !== undefined && stateStart !== undefined &&
        !actionAtDirectiveBoundary(parts, stateStart) && !INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[stateStart - 1])) &&
        !resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, end), options)) {
      const state = argumentFromParts(parts, stateStart, end, input, AdviceArgumentRole.Result, options);
      const object = argumentFromParts(parts, argumentStart, stateStart, input, AdviceArgumentRole.Object, options);
      if (state?.role === AdviceArgumentRole.Result && hasAdviceArgumentFacts(state) &&
          (object?.role === AdviceArgumentRole.Object || object?.role === AdviceArgumentRole.Container ||
           object?.role === AdviceArgumentRole.Site || object?.role === AdviceArgumentRole.Theme)) {
        state.span = rangeFor(parts, stateStart, end, c.offset);
        return { args: parsedArgs(object, state, duration) };
      }
    }
  }
  const parsed = parseDurationArgument(c.parts, c.argumentStart, c.segmentEnd, c.input, c.offset) ?? c.duration;
  return { args: parsedArgs(parsed, parsed ? undefined : argumentFromParts(
    c.parts, c.argumentStart, c.segmentEnd, c.input, undefined, c.options
  )) };
};
const DURATION_ACTIVITY_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const duration = c.duration;
  let localTime: AdviceArgument | undefined;
  const adjunctEnd = c.relIndex >= c.argumentStart ? c.relIndex : c.segmentEnd;
  for (let index = c.argumentStart; index < adjunctEnd; index += 1) {
    const part = c.parts[index];
    const declared = internalArgument(key(part), part?.sourceText ?? part?.original ?? "", c.options);
    if (declared?.role !== AdviceArgumentRole.Time) continue;
    localTime = declared;
    break;
  }
  const durationTailStart = duration?.span
    ? partIndexAfterAbsoluteSourceEnd(c.parts, duration.span.end, c.offset)
    : undefined;
  // A complete duration owns its leading and internal range relations.
  // A following temporal complement starts outside that selected span.
  const relationInDuration = c.relIndex >= 0 && duration?.span &&
    duration.span.start <= c.offset + c.parts[c.relIndex].sourceStart &&
    c.offset + c.parts[c.relIndex].sourceEnd <= duration.span.end;
  const tailRelation = relationInDuration && durationTailStart !== undefined && durationTailStart < c.segmentEnd
    ? actionArgumentRelation(key(c.parts[durationTailStart]), c.definition.preferredRelationSemanticClasses) : undefined;
  const tailRelationIndex = tailRelation ? durationTailStart! : -1;
  const intervalTail = relationHasSemanticClass(tailRelation, "interval");
  // A trailing condition starts outside the selected Activity; its governor
  // cannot move the Activity's start past its already bounded source.
  const activityStart = intervalTail ? tailRelationIndex + 1
    : relationHasGrammarFeature(c.relation, "includeDuration") && duration
    ? undefined
    : relationInDuration ? (tailRelationIndex < 0 ? durationTailStart : undefined)
    : c.relIndex >= 0 && !c.conditionalTail
      ? c.relIndex + 1
      : durationTailStart ?? c.argumentStart;
  // A complete registered event closes before the next temporal governor.
  // Keep the existing full extent for unresolved or internally modified activities.
  let activityEnd = c.segmentEnd;
  let activity: AdviceArgument | undefined;
  let measuredActivity = false;
  if (duration?.span && duration.quantity && activityStart !== undefined &&
      relationHasSemanticClass(c.relation, "temporal")) {
    // The selected event nominal, not the advised administration, owns this
    // following measure. Consult its registered valence at this bounded span.
    for (let index = activityStart + 1; index < c.segmentEnd; index++) {
      const start = c.offset + c.parts[index].sourceStart;
      if (start < duration.span.start) continue;
      if (start === duration.span.start) {
        activity = knownTemporalActivity(c.parts, activityStart, index, c.input, c.options, true);
        if (activity) {
          activityEnd = index;
          measuredActivity = true;
        }
      }
      break;
    }
  }
  if (!activity && activityStart !== undefined && activityStart < c.segmentEnd) {
    if (activityStart === c.relIndex + 1 && c.relationTargetEnd < c.segmentEnd &&
        relationHasGrammarFeature(actionArgumentRelation(key(c.parts[c.relationTargetEnd])), "activityFallback")) {
      activity = knownTemporalActivity(c.parts, activityStart, c.relationTargetEnd, c.input, c.options);
      if (activity) activityEnd = c.relationTargetEnd;
    }
    activity ??= knownTemporalActivity(c.parts, activityStart, activityEnd, c.input, c.options);
    const relation = intervalTail ? tailRelation : c.relation;
    if (!activity && (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
      // A complete registered position (a meal or a daypart) is the
      // selected Time of this procedure, not its unresolved Activity.
      // Keep a provider's declared nominal and a real Activity intact.
      const bounds = semanticArgumentBounds(c.parts, activityStart, activityEnd);
      const position = recurringPositionAt(c.parts, bounds.start, bounds.endExclusive, c.input, c.options);
      if (position && bounds.start + position.length === bounds.endExclusive) {
        const time = timeArgumentFromParts(c.parts, bounds.start, bounds.endExclusive,
          c.input, true, c.options, true, relation);
        if (time?.role === AdviceArgumentRole.Time)
          activity = { ...time, relation };
      }
    }
    activity ??= argumentFromParts(c.parts, activityStart, activityEnd, c.input, AdviceArgumentRole.Activity, c.options);
  }
  if (activity && activityStart !== undefined) {
    const bounds = semanticArgumentBounds(c.parts, activityStart, activityEnd);
    activity = {
      ...activity,
      span: {
        start: c.offset + c.parts[bounds.start].sourceStart,
        end: c.offset + c.parts[bounds.endExclusive - 1].sourceEnd
      }
    };
    // A complete Duration owns its lead; a following interval owns this
    // selected nominal and does not replace the Duration's own governor.
    if (intervalTail) activity.relation = tailRelation;
    // The governed Activity and a local Time can coexist. Only Stop
    // licenses a bare adjacent measure as an event offset.
    const relative = c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After;
    const selectedActivity = activity.role === AdviceArgumentRole.Activity &&
      (relative || c.relation === AdviceRelation.Until && activity.conceptId);
    if (selectedActivity) activity.relation = c.relation;
    if (ownsProcedureDisplacement(c.definition) && duration &&
        !duration.relation && durationTailStart === c.relIndex) {
      // A named event can also have a non-temporal lexical reading.
      // Require the whole governed nominal, never a matching prefix.
      const named = !selectedActivity && relative ? eventTimingExpressionAt(c.parts, activityStart) : undefined;
      if (selectedActivity || named && activityStart + named.length === activityEnd)
        duration.relation = c.relation;
    }
  }
  if (!activity) {
    const configured = c.definition.argumentParserConfig;
    const implicitConcept = configured?.implicitMatchedConcept;
    const matchedSurface = sourceFor(c.parts, c.actionIndex, c.argumentStart, c.input);
    if (implicitConcept && normalizeActionSurface(matchedSurface).indexOf(implicitConcept) >= 0) {
      activity = internalArgument(implicitConcept, matchedSurface, c.options);
      if (activity) activity.role = configured?.implicitMatchedRole ?? AdviceArgumentRole.Activity;
    }
  }
  if (measuredActivity && activity && duration?.quantity) {
    activity = { ...activity, quantity: duration.quantity,
      span: { start: activity.span!.start, end: duration.span!.end } };
  }
  const args = parsedArgs(measuredActivity ? undefined : duration, localTime, activity);
  // A Duration lead already supplies the compatibility frame summary.
  // Keep that provider-visible summary while the later nominal owns its interval.
  return relationInDuration ? { args,
    ownsFrameRelation: relationHasGrammarFeature(c.relation, "includeDuration") ? undefined : true as const,
    tailRelationIndex: intervalTail && activity ? -1 : tailRelationIndex } : { args };
};
const PREPOSED_DURATION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const action = c.parts[c.actionIndex];
  if (!action) return { args: [] };
  for (let start = Math.max(0, c.actionIndex - 4); start < c.actionIndex; start += 1) {
    const duration = durationArgumentAt(c.parts, start, c.actionIndex, c.input, c.offset);
    if (!duration?.span) continue;
    const gap = c.input.slice(duration.span.end - c.offset, action.sourceStart);
    if (!gap.trim()) return { args: [duration] };
  }
  return { args: [] };
};

const ACTIVITY_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const configured = c.definition.argumentParserConfig;
  const matchedSurface = sourceFor(c.parts, c.actionIndex, c.argumentStart, c.input);
  const implicitConcept = configured?.implicitMatchedConcept;
  const implicitRole = configured?.implicitMatchedRole ?? AdviceArgumentRole.Activity;
  const implicit = implicitConcept && normalizeActionSurface(matchedSurface).indexOf(implicitConcept) >= 0
    ? internalArgument(implicitConcept, matchedSurface, c.options) : undefined;
  if (implicit) implicit.role = implicitRole;
  return { args: parsedArgs(implicit ?? argumentFromParts(
    c.parts, c.argumentStart, c.segmentEnd, c.input, AdviceArgumentRole.Activity, c.options
  )) };
};
const ACTION_ARGUMENT_PARSERS: Record<MedicationInstructionActionArgumentParser, ActionArgumentParser> = {
  default: DEFAULT_ACTION_ARGUMENT_PARSER,
  "container-activity": CONTAINER_ACTIVITY_ARGUMENT_PARSER,
  "theme-destination-amount": THEME_DESTINATION_AMOUNT_ARGUMENT_PARSER,
  "object-amount-material": OBJECT_AMOUNT_MATERIAL_ARGUMENT_PARSER,
  "amount-material-destination": AMOUNT_MATERIAL_DESTINATION_ARGUMENT_PARSER,
  "amount-duration": AMOUNT_DURATION_ARGUMENT_PARSER,
  "object-duration": OBJECT_DURATION_ARGUMENT_PARSER,
  "object-time": OBJECT_TIME_ARGUMENT_PARSER,
  "mix-substance": MIX_SUBSTANCE_ARGUMENT_PARSER,
  result: RESULT_ARGUMENT_PARSER,
  site: SITE_ARGUMENT_PARSER,
  "site-relation": SITE_RELATION_ARGUMENT_PARSER,
  duration: DURATION_ARGUMENT_PARSER,
  // A bare duration still retains its preceding typed target and local Time.
  "bare-duration": OBJECT_DURATION_ARGUMENT_PARSER,
  "preposed-duration": PREPOSED_DURATION_ARGUMENT_PARSER,
  "duration-activity": DURATION_ACTIVITY_ARGUMENT_PARSER,
  activity: ACTIVITY_ARGUMENT_PARSER
};
interface SelectedElapsedArguments {
  duration: AdviceArgument;
  cadence?: TextRange;
  temporalAdjunct?: AdviceArgument;
}

type MeasuredTemporalReference = TextRange & {
  timing?: TextRange;
  clockTiming?: { arguments: AdviceArgument[]; startIndex: number; endIndex: number; sourceEnd: number };
  continuation?: { span: TextRange; lemma: string };
};
type InterleavedCadence = TextRange & { meal?: TextRange; measuredReference?: MeasuredTemporalReference };

interface FrameRelationAnalysis {
  nextRelationIndex: number;
  nextRelation: AdviceRelation | undefined;
  relationTargetEnd: number;
  semanticEnd: number;
  relation: AdviceRelation | undefined;
  secondaryActivityRelation: AdviceRelation | undefined;
  relationTimes: AdviceArgument[] | undefined;
  accompaniment: AdviceArgument | undefined;
  amountEnd: number;
  laterComplements: AdviceArgument[] | undefined;
}

/** The registered guard marker owns its entire lead, including any
 * modifier on the other side of an already selected lexical boundary. */
function guardLeadBoundary(parts: Lexeme[], first: number, marker: number, input: string,
  options: ParseOptions | undefined): number {
  if (marker <= first || !parts[marker]) return marker;
  const start = parts[first].sourceStart, end = parts[marker].sourceEnd;
  const lexicon = medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(input));
  const source = input.slice(start, end);
  const lead = lexicon.guardLead.exec(source);
  let boundary = marker;
  if (lead && lead.index + lead[0].length === source.length) {
    const markerStart = start + lead.index;
    while (boundary > first && parts[boundary - 1].sourceStart >= markerStart) boundary--;
  }
  // The selected negator is part of the marker, not the preceding nominal.
  if (boundary > first) {
    const previous = parts[boundary - 1], current = parts[boundary];
    if (negatesConditionLead(input.slice(previous.sourceStart, current.sourceEnd),
        current.sourceStart - previous.sourceStart, lexicon)) boundary--;
  }
  return boundary;
}

function analyzeFrameRelations(
  parts: Lexeme[],
  argumentStart: number,
  argumentLimit: number,
  input: string,
  offset: number,
  options: ParseOptions | undefined,
  definition: MedicationInstructionActionDefinition,
  relIndex: number,
  rawRelation: AdviceRelation | undefined,
  conditionalTail: boolean,
  directObjectValence: boolean,
  nominalAccompanimentValence: boolean,
  selectedTemporalAdjunct: AdviceArgument | undefined,
  duration: AdviceArgument | undefined
): FrameRelationAnalysis {
  // A conditional daughter starts a different constituent. Its later
  // temporal relations cannot become arguments of the preceding action.
  let nextRelationIndex = relIndex >= 0 && !conditionalTail
    ? relationIndex(parts, relIndex + 1, argumentLimit, options) : -1;
  // A caller-declared material is a complete lexical daughter. A word
  // inside its own source (such as a relation marker) is not a second
  // complement. Re-enter relation selection at the actual nominal boundary.
  if (nextRelationIndex >= 0 && relationHasGrammarFeature(rawRelation, "accompanimentComplement") &&
      options?.instructionConceptMap) {
    const start = relIndex + 1;
    const end = Math.max(registeredArgumentEnd(parts, start, argumentLimit, input, options, AdviceArgumentRole.Substance),
      registeredArgumentEnd(parts, start, argumentLimit, input, options, AdviceArgumentRole.Material));
    if (nextRelationIndex < end) nextRelationIndex = relationIndex(parts, end, argumentLimit, options);
  }
  // A governed action or Until result owns its internal locative nominal.
  // Continue to the next independent adjunct before bounding that constituent;
  // a relation-looking word at the result's start cannot erase the result.
  if (rawRelation === AdviceRelation.Until || relationHasGrammarFeature(rawRelation, "activityFallback") &&
      resolveMedicationInstructionAction(key(parts[relIndex + 1]), options)) {
    while (nextRelationIndex >= 0 &&
        relationHasSemanticClass(actionArgumentRelation(key(parts[nextRelationIndex])), "locative")) {
      const following = relationIndex(parts, nextRelationIndex + 1, argumentLimit, options);
      // ON/AT/IN can also own a known Time. Its existing typed meaning wins
      // over the locative surface shared with an activity's site.
      if (timeArgumentFromParts(parts, nextRelationIndex + 1,
          following >= 0 ? following : argumentLimit, input, true, options)) break;
      nextRelationIndex = following;
    }
  }
  const marker = nextRelationIndex >= 0
    ? actionArgumentRelation(
        key(parts[nextRelationIndex]),
        definition.preferredRelationSemanticClasses
      )
    : undefined;
  // Two adjacent heads can introduce one Clock complement. An
  // immediate clock marker keeps its outer direction or endpoint.
  // A prior nominal or result leaves the next relation intact.
  const nextRelation = (rawRelation === AdviceRelation.Until ||
      rawRelation === AdviceRelation.Before || rawRelation === AdviceRelation.After) && marker === AdviceRelation.On &&
      nextRelationIndex === relIndex + 1 && (parseClockAt(parts, nextRelationIndex + 1, argumentLimit) ||
        rawRelation !== AdviceRelation.Until && unresolvedHourAt(parts, nextRelationIndex + 1, argumentLimit, options))
    ? rawRelation : marker;
  // A condition starts its own daughter after any number of complements.
  // Select that boundary before a quantity or temporal argument can absorb it.
  let semanticEnd = argumentLimit;
  for (let index = relIndex; index >= 0;
      index = index === relIndex ? nextRelationIndex : relationIndex(parts, index + 1, argumentLimit, options)) {
    const candidate = index === relIndex ? rawRelation : index === nextRelationIndex ? nextRelation
      : actionArgumentRelation(key(parts[index]), definition.preferredRelationSemanticClasses);
    if (relationHasGrammarFeature(candidate, "conditionalTail")) {
      semanticEnd = guardLeadBoundary(parts, argumentStart, index, input, options);
      // This newly closed condition boundary leaves a preceding coordinator
      // with its own chart daughter, as the ordinary lexical boundary does.
      while (semanticEnd > argumentStart &&
          (ACTION_COORDINATION_CONNECTORS.has(key(parts[semanticEnd - 1])) ||
           /^[,;:]$/u.test(key(parts[semanticEnd - 1])))) semanticEnd--;
      break;
    }
  }
  // The condition may also own a leading coordinator. Its boundary
  // limits every selected nominal, including the first accompaniment.
  let relationTargetEnd = nextRelationIndex >= 0 && nextRelationIndex < semanticEnd
    ? nextRelationIndex : semanticEnd;
  const relation = conditionalTail ? undefined : rawRelation;
  const secondaryActivityTarget = nextRelationIndex >= 0
    ? resolveMedicationInstructionAction(key(parts[nextRelationIndex + 1]), options)
    : undefined;
  const secondaryActivityRelation = nextRelationIndex >= 0 &&
    secondaryActivityTarget &&
    relationHasGrammarFeature(nextRelation, "activityFallback")
      ? nextRelation
      : undefined;
  let relationTimes = selectedTemporalAdjunct ? [selectedTemporalAdjunct] : (directObjectValence || nominalAccompanimentValence) &&
    relIndex >= 0 && !conditionalTail && relationHasGrammarFeature(relation, "timeComplement")
    ? timeArgumentsFromParts(parts, relIndex + 1, semanticEnd, input, offset, relation, relationTargetEnd, options,
        definition.argumentParser === "site-relation") : undefined;
  let accompaniment = nominalAccompanimentValence && !relationTimes && relIndex >= 0
    ? nominalAccompanimentArgument(parts, relIndex + 1, relationTargetEnd, input, offset, relation, options, duration)
    : undefined;
  let laterComplements: AdviceArgument[] | undefined;
  // A complete recurring Event can follow a governed nominal without
  // another preposition. The relation selects that first nominal, not an
  // invented Time extending from the material through the last daypart.
  if (nominalAccompanimentValence && !selectedTemporalAdjunct && (relationTimes?.length === 1 ||
      accompaniment && !accompaniment.conceptId && !accompaniment.quantity) &&
      relationHasGrammarFeature(relation, "accompanimentComplement") && !conditionalTail) {
    const first = relIndex + 1;
    for (let i = first + 1; i < relationTargetEnd; i++) {
      const recurring = recurringEventTime(parts, i, relationTargetEnd, input, offset, options);
      if (!recurring || options?.instructionConceptMap && registeredArgumentEnd(parts, first, relationTargetEnd,
          input, options, undefined, i) > i) continue;
      const noun = nominalAccompanimentArgument(parts, first, i, input, offset, relation, options);
      if (!noun?.span || noun.span.end !== offset + parts[i - 1].sourceEnd ||
          noun.role !== AdviceArgumentRole.Material && noun.role !== AdviceArgumentRole.Substance) continue;
      accompaniment = noun;
      laterComplements = recurring;
      relationTimes = undefined;
      relationTargetEnd = i;
      break;
    }
  }
  const headOwnsAmount = accompaniment !== undefined && !doseDefiningAccompaniment(definition, accompaniment) ||
    directObjectValence && !relationTimes &&
      relationHasGrammarFeature(relation, "accompanimentComplement") ||
    (definition.argumentParser === "amount-material-destination" || definition.argumentParser === "mix-substance") &&
      !relationHasSemanticClass(relation, "temporal");
  let amountEnd = headOwnsAmount && relIndex >= argumentStart ? Math.min(relIndex, semanticEnd) : semanticEnd;
  // Retain each selected nominal accompaniment, including WITH ... WITHOUT
  // ... . A leading Time does not transfer a later material quantity to the
  // head; every complement keeps its own relation and source extent.
  if (relIndex >= argumentStart && (nominalAccompanimentValence ||
      !headOwnsAmount && definition.acceptsAmount && (relationTimes || relationHasSemanticClass(relation, "temporal")))) {
    let index = nextRelationIndex, current = nextRelation;
    while (index >= 0 && index < semanticEnd) {
      const following = relationIndex(parts, index + 1, semanticEnd, options);
      const complementEnd = following < 0 ? semanticEnd : following;
      const nominal = nominalAccompanimentValence
        ? nominalAccompanimentArgument(parts, index + 1, complementEnd, input, offset, current, options, duration)
        : undefined;
      const ownsQuantity = nominal !== undefined || (directObjectValence
        ? relationHasGrammarFeature(current, "accompanimentComplement") &&
          !timeArgumentFromParts(parts, index + 1, complementEnd, input, false, options)
        : (definition.argumentParser === "amount-material-destination" || definition.argumentParser === "mix-substance") &&
          !relationHasSemanticClass(current, "temporal"));
      if (ownsQuantity) {
        if (!doseDefiningAccompaniment(definition, nominal)) amountEnd = Math.min(amountEnd, index);
        if (nominal) (laterComplements ??= []).push(nominal);
        else if (directObjectValence) {
          const companion = current === AdviceRelation.With &&
            dependentRepeatPosition(definition, parts, argumentStart, semanticEnd, options)
            ? nominalAccompanimentArgument(parts, index + 1, complementEnd, input, offset, current, options, duration, true)
            : quantifiedEntityArgument(parts, index + 1, complementEnd, input, offset, AdviceArgumentRole.Substance, options);
          if (companion) {
            companion.relation = current;
            (laterComplements ??= []).push(companion);
          }
        }
        if (!nominalAccompanimentValence) break;
      }
      index = following;
      current = index >= 0 ? actionArgumentRelation(key(parts[index]),
        definition.preferredRelationSemanticClasses) : undefined;
    }
  }
  return {
    nextRelationIndex, nextRelation, relationTargetEnd, semanticEnd,
    relation, secondaryActivityRelation, relationTimes, accompaniment,
    amountEnd, laterComplements
  };
}

function appendFrameTemporalTail(
  parts: Lexeme[],
  argumentLimit: number,
  semanticEnd: number,
  input: string,
  offset: number,
  options: ParseOptions | undefined,
  definition: MedicationInstructionActionDefinition,
  args: AdviceArgument[],
  temporalIndex: number,
  nextRelationIndex: number,
  nextRelation: AdviceRelation | undefined,
  relationTimes: AdviceArgument[] | undefined,
  selectedTemporalAdjunct: AdviceArgument | undefined,
  secondaryActivityRelation: AdviceRelation | undefined,
  duration: AdviceArgument | undefined,
  trailingCourse?: AdviceArgument
): {
  semanticEnd: number;
  temporalIndex: number;
  temporalRelation: AdviceRelation | undefined;
  nextTimes: AdviceArgument[] | undefined;
  courseCompanion: AdviceArgument | undefined;
} {
  const durationSpan = temporalIndex >= 0
    ? (trailingCourse ?? args.find(arg => arg.role === AdviceArgumentRole.Duration))?.span : undefined;
  const durationStart = durationSpan
    ? partIndexForAbsoluteSourceStart(parts, durationSpan.start, offset) : undefined;
  const durationEnd = durationSpan
    ? partIndexAfterAbsoluteSourceEnd(parts, durationSpan.end, offset) : undefined;
  // A selected Duration is a complete daughter. A following relation starts
  // its own complement; a preceding clock ends before that same Duration.
  if (temporalIndex >= 0 && durationStart !== undefined && durationEnd !== undefined &&
      durationStart <= temporalIndex && temporalIndex < durationEnd && durationEnd < semanticEnd &&
      actionArgumentRelation(key(parts[durationEnd]), definition.preferredRelationSemanticClasses))
    temporalIndex = durationEnd;
  const temporalRelation = temporalIndex === nextRelationIndex ? nextRelation
    : actionArgumentRelation(key(parts[temporalIndex]), definition.preferredRelationSemanticClasses);
  // A multi-complement valence can discover a condition after its second
  // destination. End the action at that boundary so the existing graph
  // relation owner keeps the condition and its complete source span.
  if (temporalIndex >= 0 && relationHasGrammarFeature(temporalRelation, "conditionalTail"))
    semanticEnd = Math.min(semanticEnd, temporalIndex);
  const nextTemporal = temporalIndex >= 0 &&
    relationHasSemanticClass(temporalRelation, "temporal") &&
    relationHasGrammarFeature(temporalRelation, "activityFallback")
      ? temporalRelation : undefined;
  // The shared time grammar licenses clock and event daughters after an
  // earlier complement, including a material amount or procedure duration.
  const temporalEnd = temporalIndex >= 0 && durationStart !== undefined && temporalIndex < durationStart
    ? Math.min(semanticEnd, durationStart) : semanticEnd;
  // A choice is one complete Time daughter even when it spans two overt
  // temporal relations. Its covered relation cannot add another clock.
  const selectedTimeSpan = relationTimes?.length === 1 ? relationTimes[0].span : undefined;
  let nextTimes = relationTimes && (selectedTemporalAdjunct || relationTimes.length > 1 || selectedTimeSpan && temporalIndex >= 0 &&
      offset + parts[temporalIndex].sourceStart >= selectedTimeSpan.start &&
      offset + parts[temporalIndex].sourceStart < selectedTimeSpan.end) ? relationTimes
    : temporalIndex >= 0 && relationHasGrammarFeature(temporalRelation, "timeComplement")
      ? timeArgumentsFromParts(parts, temporalIndex + 1, temporalEnd, input, offset, temporalRelation, temporalEnd, options,
          args[1]?.role === AdviceArgumentRole.Material || args[1]?.role === AdviceArgumentRole.Substance,
          definition.semanticClass === "course" || temporalRelation === AdviceRelation.Until) : undefined;
  // The Action can select both a Time and a separately governed Course.
  // Retain both original daughters, not one Activity spanning both intervals.
  let followingCourse: AdviceArgument | undefined;
  if (!nextTimes && nextTemporal && temporalIndex + 2 < temporalEnd) {
    const start = temporalIndex + 1;
    // A relation inside the selected provider nominal belongs to that nominal.
    const declared = registeredArgumentEnd(parts, start, temporalEnd, input, options, AdviceArgumentRole.Activity);
    const split = relationIndex(parts, declared, temporalEnd, options);
    if (split > start && relationHasGrammarFeature(actionArgumentRelation(key(parts[split])), "durationLead") &&
        (!options?.instructionConceptMap || !resolveMedicationInstructionConcept(
          canonicalTokenRange(parts, start, temporalEnd), options))) {
      const course = durationNominalAt(parts, split, temporalEnd);
      if (course?.span.end === temporalEnd && course.synsem.head.schedule?.duration) {
        const argument = completeCourseArgument(parts, split, temporalEnd, input, offset);
        if (argument) {
          nextTimes = timeArgumentsFromParts(parts, start, split, input, offset, nextTemporal, split, options, false, true);
          if (nextTimes) followingCourse = argument;
        }
      }
    }
  }
  // An explicit clock can sit between the recurring position
  // and its governed material. Both remain on the same Repeat.
  const timedMaterial = !nextTimes && temporalRelation === AdviceRelation.With && temporalIndex > 0 &&
    definition.semanticClass === "repeat" && !definition.definesDose &&
    args.some(arg => isClockTimeArgument(arg) && arg.span?.end === offset + parts[temporalIndex - 1].sourceEnd);
  const companionEnd = timedMaterial ? temporalEnd : semanticEnd;
  const courseCompanion = !nextTimes && (definition.semanticClass === "course" || timedMaterial) && temporalIndex >= 0
    ? nominalAccompanimentArgument(parts, temporalIndex + 1, companionEnd,
        input, offset, temporalRelation, options, duration, timedMaterial) ??
      argumentFromParts(parts, temporalIndex + 1, companionEnd, input,
        temporalRelation === AdviceRelation.Until ? AdviceArgumentRole.Result
          : nextTemporal ? AdviceArgumentRole.Activity : undefined, options) : undefined;
  if (nextTimes) {
    // A selected Time can also bound an unresolved anatomical complement.
    // Require the same source interval and the actual temporal governor.
    // Keep whole registered nominals and independently governed Sites.
    const target = parts[temporalIndex + 1];
    let displacement: AdviceArgument | undefined;
    let selectedTime = false;
    if (temporalIndex >= 0 && target && temporalIndex + 1 < temporalEnd)
      for (const time of nextTimes) if ((time.role === AdviceArgumentRole.Time || time.role === AdviceArgumentRole.Activity && !!time.conceptId) &&
          time.span?.start === offset + target.sourceStart) {
        selectedTime = true;
        break;
      }
    if (selectedTime) {
      // A measured Event starts at its displacement, not at its governor.
      // Its exact typed left edge cannot also be part of an opaque location.
      let split = temporalIndex;
      if (duration?.span && !duration.relation && relationHasGrammarFeature(temporalRelation, "durationComplement") &&
          duration.span.end === offset + parts[temporalIndex - 1]?.sourceEnd) {
        const at = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
        if (at !== undefined && eventOffsetQuantityAt({ tokens: parts, options, limit: temporalIndex }, at)?.next === temporalIndex) {
          split = at;
          if (temporalRelation === AdviceRelation.Before || temporalRelation === AdviceRelation.After)
            displacement = duration;
        }
      }
      for (let i = 0; i < args.length; i++) {
        const site = args[i];
        if (site.role !== AdviceArgumentRole.Site && site.role !== AdviceArgumentRole.Object || !site.span ||
            !relationHasSemanticClass(site.relation, "locative") ||
            site.span.start >= offset + parts[split].sourceStart ||
            site.span.end !== offset + parts[semanticEnd - 1].sourceEnd &&
              !(split !== temporalIndex && site.span.end === duration?.span?.end) ||
            hasAdviceArgumentFacts({ ...site, relation: undefined })) continue;
        const start = partIndexForAbsoluteSourceStart(parts, site.span.start, offset);
        if (start === undefined || start >= split) continue;
        const nominal = argumentFromParts(parts, start, split, input, AdviceArgumentRole.Site, options);
        if (nominal?.role === AdviceArgumentRole.Site &&
            (site.role === AdviceArgumentRole.Site || hasAdviceArgumentFacts(nominal)))
          args[i] = { ...nominal, relation: site.relation, span: rangeFor(parts, start, split, offset) };
      }
    }
    if (selectedTemporalAdjunct) pushArgument(args, selectedTemporalAdjunct);
    else {
      const bounds = semanticArgumentBounds(parts, temporalIndex + 1, temporalEnd);
      const first = parts[bounds.start], last = parts[bounds.endExclusive - 1];
      appendSelectedTemporalArguments(args, nextTimes, temporalRelation, displacement,
        first && last ? { start: offset + first.sourceStart, end: offset + last.sourceEnd } : undefined);
    }
    if (followingCourse) pushArgument(args, followingCourse);
  } else if (courseCompanion && (courseCompanion.conceptId ||
      timedMaterial && (courseCompanion.role === AdviceArgumentRole.Substance && courseCompanion.components?.length ||
        courseCompanion.role === AdviceArgumentRole.Object && !courseCompanion.quantity)) &&
      (relationHasSemanticClass(temporalRelation, "accompaniment") ||
        courseCompanion.role === AdviceArgumentRole.MealState &&
          (relationHasSemanticClass(temporalRelation, "temporal") || relationHasSemanticClass(temporalRelation, "locative")))) {
    pushArgument(args, { ...courseCompanion, relation: temporalRelation,
      span: rangeFor(parts, temporalIndex + 1, companionEnd, offset) });
  } else if (temporalIndex >= 0 && temporalRelation === AdviceRelation.Until &&
      !completesStatedLength(parts, temporalIndex, semanticEnd, input, offset)) {
    const result = courseCompanion ?? argumentFromParts(parts, temporalIndex + 1, semanticEnd, input, AdviceArgumentRole.Result, options);
    if (result) {
      result.relation = temporalRelation;
      if (definition.semanticClass === "course" && duration?.quantity)
        result.span = rangeFor(parts, temporalIndex + 1, semanticEnd, offset);
      pushArgument(args, result);
    }
  } else if (nextTemporal && duration?.quantity && duration.span &&
      relationHasGrammarFeature(nextTemporal, "durationComplement") &&
      duration.span.start === offset + parts[temporalIndex + 1]?.sourceStart &&
      duration.span.end === offset + parts[semanticEnd - 1]?.sourceEnd &&
      (!options?.instructionConceptMap || !resolveMedicationInstructionConcept(duration.text, options))) {
    // An exact registered measure is the governor's Duration daughter, not
    // the otherwise opaque Activity used for an unrecognized event nominal.
    pushArgument(args, { ...duration, relation: nextTemporal });
  } else if (nextTemporal && temporalIndex >= 0) {
    const eventStart = temporalIndex + 1;
    const sourceEvent = trimSemanticText(sourceFor(parts, eventStart, semanticEnd, input));
    let event = courseCompanion ?? argumentFromParts(
      parts, eventStart, semanticEnd, input, AdviceArgumentRole.Activity, options
    );
    if ((event?.role !== AdviceArgumentRole.Activity && event?.role !== AdviceArgumentRole.Time &&
         event?.role !== AdviceArgumentRole.MealState) || !event.conceptId) {
      const target = resolveMedicationInstructionAction(key(parts[eventStart]), options);
      // Only an EXPLICIT declared event-activity concept licenses semantic
      // normalization. A method-coded verb is insufficient evidence:
      // "placing the tablet under the tongue" is NOT interchangeable with
      // "taking medication". Unknown activity daughters stay source-backed.
      const implicit = target?.argumentParserConfig?.implicitMatchedConcept;
      const declared = implicit
        ? internalArgument(implicit, sourceEvent, options) : undefined;
      if (declared?.role === AdviceArgumentRole.Activity) {
        event = declared;
      } else if (event?.role !== AdviceArgumentRole.Activity && event?.role !== AdviceArgumentRole.Time &&
          event?.role !== AdviceArgumentRole.MealState) {
        event = undefined;
      }
    }
    if (event) {
      const first = parts[eventStart];
      const last = parts[semanticEnd - 1];
      pushArgument(args, {
        ...event,
        relation: nextTemporal,
        ...(first && last ? {span:{
          start:offset+first.sourceStart,end:offset+last.sourceEnd
        }}:{})
      });
    }
  } else if (secondaryActivityRelation && nextRelationIndex >= 0) {
    pushArgument(args, governedActionComplement(argumentFromParts(
      parts, nextRelationIndex + 1, argumentLimit, input, AdviceArgumentRole.Activity, options
    ), secondaryActivityRelation, rangeFor(parts, nextRelationIndex + 1, argumentLimit, offset)));
  } else if (temporalIndex >= 0 &&
      (definition.argumentParser === "object-duration" || definition.argumentParser === "bare-duration") &&
      relationHasGrammarFeature(temporalRelation, "timeComplement")) {
    // This valence already retains an opaque first Time complement. Preserve
    // a later calendar nominal separately from its preceding typed site too.
    const bounds = semanticArgumentBounds(parts, temporalIndex + 1, semanticEnd);
    const time = argumentFromParts(parts, bounds.start, bounds.endExclusive, input, AdviceArgumentRole.Time, options);
    if (time) {
      time.relation = temporalRelation;
      time.span = { start: offset + parts[bounds.start].sourceStart,
        end: offset + parts[bounds.endExclusive - 1].sourceEnd };
      pushArgument(args, time);
    }
  }
  return { semanticEnd, temporalIndex, temporalRelation, nextTimes, courseCompanion };
}

// A registered argument may contain relation, timing or PRN words.
// For a selected role keep the longest match. Otherwise any match protects the nominal.
// Only a following daughter can introduce an independent adjunct. Follow
// the provider's lexical prefixes, including contiguous Thai surfaces.
function registeredArgumentEnd(parts: Lexeme[], start: number, limit: number, input: string,
  options?: ParseOptions, role?: AdviceArgumentRole, past = start, longest = role !== undefined): number {
  let end = start;
  if (!options?.instructionConceptMap) return end;
  for (let cursor = start + 1; cursor <= limit; cursor++) {
    const text = sourceFor(parts, start, cursor, input);
    const canonical = canonicalTokenRange(parts, start, cursor);
    const raw = registeredConceptSurfaceState(text, options);
    const normalized = text === canonical ? raw : registeredConceptSurfaceState(canonical, options);
    if (!raw && !normalized) break;
    if (cursor <= past || raw !== 2 && normalized !== 2) continue;
    if (role && resolveMedicationInstructionConcept(raw === 2 ? text : canonical, options)?.role !== role) continue;
    if (!longest) return cursor;
    end = cursor;
  }
  return end;
}

/** One overt Time selected by a registered relation. Caller-defined
 * nominals retain their own type and longest known extent. */
function governedTimeOperand(parts: Lexeme[], lead: number, limit: number, input: string,
  options?: ParseOptions): { end: number; event?: EventTiming; direct?: true } | undefined {
  const relation = actionArgumentRelation(key(parts[lead]));
  if (!relationHasGrammarFeature(relation, "timeComplement") || lead + 1 >= limit) return;
  const first = lead + 1, declared = registeredArgumentEnd(parts, first, limit, input, options);
  if (declared > first) {
    const time = registeredArgumentEnd(parts, first, limit, input, options, AdviceArgumentRole.Time);
    return time >= declared ? { end: time } : undefined;
  }
  let start = first;
  while (start < limit && EVENT_ARTICLE_TOKENS.has(key(parts[start]))) start++;
  const clock = parseClockAt(parts, start, limit);
  if (clock) return { end: start + clock.tokens.length };
  const event = eventTimingExpressionAt(parts, start);
  return event && start + event.length <= limit ? {
    end: start + event.length, event: event.timing,
    ...(relationHasGrammarFeature(relation, "directTimeRealization") ? { direct: true as const } : {})
  } : undefined;
}

/** A governed daypart can select a bare civil hour. Without an authored unit
 * this does not prove an amount, or a particular clock interpretation. */
export function governedScalarTime(parts: Lexeme[], start: number, end: number, source: string, options?: ParseOptions):
    "timed-amount" | "possible-clock" | undefined {
  const scalar = plainClinicalNumberAt({ tokens: parts, options, limit: end }, start);
  const time = scalar && governedTimeOperand(parts, scalar.numericIndex + 1, end, source, options);
  if (!scalar || !time) return;
  const daypart = time.direct && time.event && DOSE_TARGET_DAYPART_CLOCK_RANGES.get(time.event);
  const hour = scalar.value;
  return daypart && scalar.numericIndex === start && Number.isInteger(hour) && hour >= 0 && hour < 24 &&
    (clockHourInRange(hour, daypart) || hour > 0 && hour <= 12 &&
      (clockHourInRange(hour % 12, daypart) || clockHourInRange(hour % 12 + 12, daypart)))
    ? "possible-clock" : "timed-amount";
}

/** A verb can name the unsided organ before the Amount while its side follows
 * it. The organ then belongs to the head; the sided phrase is the Site. */
export function organRestatedAfterAmount(
  parts: Lexeme[], organ: number, end: number, options?: ParseOptions
): boolean {
  // The verb can be the last source token.
  if (organ >= Math.min(end, parts.length)) return false;
  const region = siteCodingAt(parts, organ, organ + 1, options);
  if (!region) return false;
  // At most one per-dose marker may introduce the Amount.
  for (let start = organ + 1; start < end && start <= organ + 2; start++) {
    const amount = medicationAmountAt({ tokens: parts, options, limit: end }, start);
    if (!amount) continue;
    if (parts[amount.end]?.siteSuffixLength && suffixedSiteAt(parts, organ, amount.end, end, options?.siteCodeMap))
      return true;
    for (let stop = Math.min(end, amount.end + 4); stop > amount.end; stop--) {
      const sided = siteCodingAt(parts, amount.end, stop, options);
      if (sided && lateralizesBodySite({ coding: region }, { coding: sided })) return true;
    }
    return false;
  }
  return false;
}

function siteCodingAt(parts: readonly Lexeme[], start: number, end: number, options?: ParseOptions) {
  let text = "";
  for (let index = start; index < end; index++)
    text += (index > start && parts[index].sourceStart > parts[index - 1].sourceEnd ? " " : "") + parts[index].original;
  return resolveBodySiteLexemeMeaning(text, options?.siteCodeMap, undefined, true)?.definition?.coding;
}

function buildActionFrame(
  parts: Lexeme[],
  segmentStart: number,
  segmentEnd: number,
  argumentStart: number,
  input: string,
  offset: number,
  sequenceIndex: number,
  options?: ParseOptions,
  prefixed?: ActionDirectiveSelection,
  firstAdministrationTime?: AdviceArgument,
  bound?: number | { start: number; args: AdviceArgument[]; activity?: boolean; nominal?: { role: AdviceArgumentRole; conceptId?: string } },
  selectedElapsed?: SelectedElapsedArguments,
  intrinsicMatch?: ActionMatch,
  routeEndAt?: RouteEndAt,
  interleavedCadence = selectedElapsed?.cadence,
  measuredCompanions?: AdviceArgument,
  selectedCompanions?: readonly AdviceArgument[]
): { frame: AdviceFrame; accompanimentAmounts?: HpsgInstructionDirective["accompanimentAmounts"];
  rateMaterial?: MaterialAtQuantityBoundary; possibleRepeatAmount?: AdviceArgument; directDoseNominal?: HpsgInstructionDirective["directDoseNominal"]; pendingEvent?: TextRange } | undefined {
  let actionIndex = segmentStart;
  const polarity = prefixed?.polarity;
  const modality = prefixed?.modality;
  if (prefixed) actionIndex = prefixed.actionIndex;
  const selectedMatch = intrinsicMatch ?? prefixed?.match;
  // A discovered frame boundary also bounds any earlier particle lookahead.
  const actionMatch = selectedMatch && (selectedMatch.separableParticleIndex === undefined ||
      selectedMatch.separableParticleIndex < segmentEnd) ? selectedMatch
    : actionMatchAt(parts, actionIndex, options, false, prefixed ? actionIndex : undefined,
        polarity === AdvicePolarity.Negate, true, segmentEnd);
  if (!actionMatch) return undefined;
  const definition = actionMatch.definition;
  if (definition.semanticClass === "administration" &&
      organRestatedAfterAmount(parts, argumentStart, segmentEnd, options)) argumentStart++;
  const authoredBoundStart = typeof bound === "number" ? bound : bound?.start;
  // The outer lexical partition may have ended on the bare registered
  // marker. Its own complete lead, not that interior split, owns every
  // prefix token. Establish the original argument extent before any reads.
  const argumentLimit = authoredBoundStart ?? (parts[segmentEnd] &&
    relationHasGrammarFeature(actionArgumentRelation(key(parts[segmentEnd]), definition.preferredRelationSemanticClasses), "conditionalTail")
    ? guardLeadBoundary(parts, argumentStart, segmentEnd, input, options) : segmentEnd);
  const selectedDoseSlot: { time?: DoseSlotTimeCandidate } | undefined =
    isMedicationWithholdingHeadCandidate(definition, polarity === AdvicePolarity.Negate) ||
      definition.semanticClass === "repeat" && polarity !== AdvicePolarity.Negate ? {} : undefined;
  const boundedDose = definition.argumentParserConfig?.medicationConditionEffect ||
    polarity === AdvicePolarity.Negate && selectedDoseSlot && definition.semanticClass === "administration" &&
      (!definition.argumentParser || definition.argumentParser === "default")
    ? boundedClockDoseNominal(parts, argumentStart, argumentLimit, input, offset, options)
    : definition.procedural && definition.argumentParser === "object-duration" &&
      definition.argumentParserConfig?.directObjectCategory === "recipient"
      ? boundedClockDoseNominal(parts, argumentStart, argumentLimit, input, offset, options, "recipient")
    : definition.procedural && (definition.argumentParser === "site-relation" ||
      definition.argumentParser === "amount-duration")
      ? boundedClockDoseNominal(parts, argumentStart, argumentLimit, input, offset, options, "bare")
    : definition.semanticClass === "administration" && (!definition.argumentParser || definition.argumentParser === "default")
      ? measuredClockAmount(parts, argumentStart, argumentLimit, input, offset, options)
      : undefined;
  let relationStart = definition.semanticClass === "repeat"
    ? registeredArgumentEnd(parts, argumentStart, argumentLimit, input, options, AdviceArgumentRole.Object)
    : boundedDose?.end ?? argumentStart;
  // A preposition inside a declared product does not introduce a tool.
  if (definition.argumentParser === "object-amount-material" && options?.instructionConceptMap) {
    const amount = medicationAmountAt({ tokens: parts, options, limit: argumentLimit }, argumentStart);
    if (amount?.unit) {
      const noun = instructionQuantityNominalStart(parts, amount.end, argumentLimit);
      if (noun > amount.end && noun < argumentLimit)
        relationStart = registeredArgumentEnd(parts, noun, argumentLimit, input, options);
    }
  }
  // A registered Repeat Object can contain both a measure and an
  // apparent duration. Only material outside that lexical constituent
  // can fill a separate Amount or Duration on this same action.
  const measureStart = definition.semanticClass === "repeat" ? relationStart : argumentStart;
  const relIndex = relationIndex(parts, relationStart, argumentLimit, options, false,
    definition.argumentParser === "amount-material-destination", selectedDoseSlot);
  const rawRelation = relIndex >= 0
    ? relIndex > 0 && key(parts[relIndex]) === "for" &&
        withholdingFindingLead(key(parts[relIndex - 1]), input.slice(parts[relIndex].sourceEnd - offset), options?.locale)
      ? AdviceRelation.If
      : actionArgumentRelation(
        key(parts.slice(relIndex, relIndex + 1)[0]),
        definition.preferredRelationSemanticClasses
      )
    : undefined;
  const conditionalTail = relationHasGrammarFeature(rawRelation, "conditionalTail");
  const directObjectValence = !definition.argumentParser || definition.argumentParser === "default";
  const nominalAccompanimentValence = definition.argumentParser === "amount-duration" ||
    definition.argumentParser === "site-relation";
  const selectedTemporalAdjunct = selectedElapsed?.temporalAdjunct;
  // Resolve conditional boundary first when a relation exists so duration
  // scanning stays bounded by semanticEnd identically to the unsplit path.
  let nextRelationIndex = -1;
  let nextRelation: AdviceRelation | undefined;
  let relationTargetEnd = argumentLimit;
  let semanticEnd = argumentLimit;
  let relation: AdviceRelation | undefined;
  let secondaryActivityRelation: AdviceRelation | undefined;
  let relationTimes: AdviceArgument[] | undefined = selectedTemporalAdjunct ? [selectedTemporalAdjunct] : undefined;
  let accompaniment: AdviceArgument | undefined;
  let amountEnd = argumentLimit;
  let laterComplements: AdviceArgument[] | undefined;
  let duration: AdviceArgument | undefined;
  if (relIndex >= 0) {
    // Find conditional semanticEnd before duration parsing (matches original order).
    const preAnalysis = analyzeFrameRelations(
      parts, argumentStart, argumentLimit, input, offset, options, definition,
      relIndex, rawRelation, conditionalTail, directObjectValence, nominalAccompanimentValence,
      selectedTemporalAdjunct, undefined
    );
    semanticEnd = preAnalysis.semanticEnd;
    duration = selectedElapsed?.duration ?? parseAnyDurationArgument(parts, measureStart, semanticEnd, input, offset);
    if (duration?.span) {
      const start = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
      const governor = start === undefined ? undefined
        : actionArgumentRelation(key(parts[start]), definition.preferredRelationSemanticClasses);
      if (relationHasGrammarFeature(governor, "includeDuration") ||
          relationHasGrammarFeature(governor, "durationComplement")) duration.relation = governor;
    }
    const analysis = duration !== undefined && nominalAccompanimentValence
      ? analyzeFrameRelations(
          parts, argumentStart, argumentLimit, input, offset, options, definition,
          relIndex, rawRelation, conditionalTail, directObjectValence, nominalAccompanimentValence,
          selectedTemporalAdjunct, duration
        )
      : preAnalysis;
    nextRelationIndex = analysis.nextRelationIndex;
    nextRelation = analysis.nextRelation;
    relationTargetEnd = analysis.relationTargetEnd;
    // A direct Mix and a Mix interrupted by a local Cadence select the
    // same measured material coordination. Preserve its complete
    // governor before the ordinary single-complement analysis splits it.
    if (!measuredCompanions && definition.argumentParser === "mix-substance" &&
        !polarity && !modality && offset === 0 && analysis.relation && nominalGovernor(analysis.relation))
      measuredCompanions = coordinatedMeasuredMedium(
        parts, relIndex + 1, semanticEnd, input, analysis.relation, options, routeEndAt);
    // A repeated governor inside the complete selected medium is a
    // coordinate component, not a second complement of the frame.
    const nominal = measuredCompanions?.span;
    if (nominal && relIndex + 1 < semanticEnd &&
        nominal.start === offset + parts[relIndex + 1].sourceStart &&
        nominal.end === offset + parts[semanticEnd - 1].sourceEnd) relationTargetEnd = semanticEnd;
    relation = analysis.relation;
    secondaryActivityRelation = analysis.secondaryActivityRelation;
    relationTimes = analysis.relationTimes;
    accompaniment = analysis.accompaniment;
    amountEnd = analysis.amountEnd;
    laterComplements = analysis.laterComplements;
  } else {
    duration = selectedElapsed?.duration ?? parseAnyDurationArgument(parts, measureStart, semanticEnd, input, offset);
    if (duration?.span) {
      const start = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
      const governor = start === undefined ? undefined
        : actionArgumentRelation(key(parts[start]), definition.preferredRelationSemanticClasses);
      if (relationHasGrammarFeature(governor, "includeDuration") ||
          relationHasGrammarFeature(governor, "durationComplement")) duration.relation = governor;
    }
  }
  // Unit meaning can depend on the full typed action context (a measured
  // topical line and its destination), while its numeric head stays local.
  // The clock modifier and its dose noun form one selected Object.
  // Their internal numeral cannot also fill the same head's Amount slot.
  const amountStart = boundedDose?.object.role === AdviceArgumentRole.Object &&
    boundedDose.object.conceptId === "medication-dose" ? boundedDose.end :
      measureStart;
  const amount = definition.acceptsAmount && !boundedDose?.time &&
      boundedDose?.object.role !== AdviceArgumentRole.Time && amountStart < semanticEnd
    ? parseQuantityArgument(parts, amountStart, semanticEnd, input, offset, options, amountEnd)
    : undefined;

  // A measured head can select complete Clocks or a coordinated Event and a separate Course.
  // A marked Course is explicit; an unmarked measure remains on the Event
  // unless the registered offset grammar rules it out and the Course accepts it.
  if (amount?.quantity?.unit && !modality && polarity !== AdvicePolarity.Negate &&
      directObjectValence && definitionCanRepresentPrimaryAdministration(definition) &&
      !relationTimes && !laterComplements && relationTargetEnd === semanticEnd &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After || relation === AdviceRelation.On) &&
      relIndex + 2 < semanticEnd) {
    const start = relIndex + 1;
    let split = semanticEnd - 1;
    let bound = markedCompactCourse(key(parts[split]));
    if (!bound && duration?.quantity && duration.quantity.value !== undefined &&
        !duration.quantity.comparator && !duration.quantity.range) {
      const at = terminalDurationStart(duration, parts, semanticEnd, offset);
      const displacement = at !== undefined && at > start
        ? eventOffsetQuantityAt({ tokens: parts, options, limit: semanticEnd }, at) : undefined;
      if (at !== undefined && displacement?.next === semanticEnd && !displacement.ranged &&
          !licensesTrailingEventOffset(displacement)) {
        const course = durationNominalAt(parts, at, semanticEnd);
        const schedule = course?.synsem.head.schedule;
        if (course?.span.end === semanticEnd && schedule?.duration === duration.quantity.value &&
            schedule.durationUnit && schedule.durationUnit === duration.quantity.unit) {
          split = at;
          bound = { value: schedule.duration, unit: schedule.durationUnit };
        }
      }
    }
    if (bound?.unit && Number.isFinite(bound.value) && bound.value > 0 &&
        registeredArgumentEnd(parts, start, semanticEnd, input, options, undefined, split) <= split &&
        registeredArgumentEnd(parts, split, semanticEnd, input, options) === split) {
      const times = timeArgumentsFromParts(parts, start, split, input, offset, relation, split, options, false, true);
      // The existing Time reader retains OR as one alternative, never as
      // independent clocks. Only fully selected civil points can take this bound.
      const clockCourse = relation === AdviceRelation.On && CLOCK_LEAD_TOKENS.has(key(parts[relIndex])) &&
        times?.every(isClockTimeArgument);
      const last = times && times[times.length - 1]?.span;
      const finalStart = last && partIndexForAbsoluteSourceStart(parts, last.start, offset);
      if (times && (relation === AdviceRelation.On ? clockCourse : times.length > 1) && last?.end === offset + parts[split - 1].sourceEnd &&
          finalStart !== undefined && times.every(t => t.role === AdviceArgumentRole.Time && t.relation === relation && !t.quantity) &&
          registeredArgumentEnd(parts, finalStart, semanticEnd, input, options, undefined, split) <= split) {
        relationTimes = times;
        relationTargetEnd = split;
        laterComplements = [{ role: AdviceArgumentRole.Duration, relation: AdviceRelation.For,
          text: sourceFor(parts, split, semanticEnd, input), normalized: `${bound.value} ${bound.unit}`,
          quantity: { value: bound.value, unit: bound.unit }, span: rangeFor(parts, split, semanticEnd, offset) }];
      }
    }
  }

  const argumentParser = ACTION_ARGUMENT_PARSERS[definition.argumentParser ?? "default"] ??
    DEFAULT_ACTION_ARGUMENT_PARSER;
  const parsed: ParsedActionArguments = boundedDose?.object.role === AdviceArgumentRole.Time &&
      definition.procedural && boundedDose.end === semanticEnd && !definition.argumentParserConfig?.medicationConditionEffect
    ? { args: [boundedDose.object] }
    : argumentParser({
    routeEndAt, definition, parts, actionIndex, argumentStart, boundedDose,
    segmentEnd: semanticEnd,
    input, offset, options, polarity, modality,
    relation, relIndex, relationTargetEnd, conditionalTail, relationTimes, accompaniment, amount, duration,
    interleavedCadence, measuredCompanions,
    firstAdministrationTime: firstAdministrationTime?.span && semanticEnd > argumentStart &&
      firstAdministrationTime.span.end <= offset + parts[semanticEnd - 1].sourceEnd ? firstAdministrationTime : undefined,
    separableParticleIndex: actionMatch.separableParticleIndex
  });
  const args = parsed.args;
  if (selectedCompanions && measuredCompanions) {
    const index = args.indexOf(measuredCompanions);
    if (index >= 0) args.splice(index, 1, ...selectedCompanions.map(argument =>
      ({ ...argument, relation: measuredCompanions.relation })));
  }
  const direct = args.length === 1 ? args[0] as PresentationArgument : undefined;
  const selectedDirect = args[0] as PresentationArgument | undefined;
  if (selectedDirect && !selectedDirect.span &&
      (selectedDirect[argumentPresentation]?.kind === "coordinated-nominal" ||
        !selectedDirect.relation && !selectedDirect.quantity && (selectedDirect.conceptId || selectedDirect.coding?.code))) {
    // The registered constructor selected the same original nominal in its
    // short reading and beside an overt governor. Keep the same source in
    // both, so an unrelated measured Event does not erase the short reading.
    const end = relIndex > argumentStart && relIndex < semanticEnd ? relIndex : semanticEnd;
    if (selectedDirect.text === sourceFor(parts, argumentStart, end, input))
      selectedDirect.span = rangeFor(parts, argumentStart, end, offset);
  }

  // A determiner can refine a selected Object without taking the
  // adjacent interval. Keep that Time on the exact refined daughter.
  if (boundedDose && args.some(arg => arg === boundedDose.object ||
      boundedDose.time && arg.role === boundedDose.object.role && arg.span && boundedDose.object.span &&
      arg.span.start === boundedDose.object.span.start && arg.span.end === boundedDose.object.span.end)) {
    pushArgument(args, boundedDose.site);
    pushArgument(args, boundedDose.precedingWeekday);
    pushArgument(args, boundedDose.time);
  }
  // A modal, indicated or bounded Repeat can select an Amount
  // without a standing interval. Only a complete, unresolved
  // direct nominal can fill the slot. Preserve a registered Object.
  const localTime = typeof bound === "object" && (delimitedRepeatIndication(parts, segmentEnd) ||
    bound.args.some(arg => isRepeatOccurrence(arg) || !arg.normalized && isLocalRepeatEvent(arg)));
  if (definition.semanticClass === "repeat" && definition.acceptsAmount === undefined &&
      directObjectValence && polarity !== AdvicePolarity.Negate &&
      (modality || localTime ? args.length === 1 && semanticEnd > argumentStart &&
        !definition.argumentParserConfig?.directObjectRole && !definition.argumentParserConfig?.directObjectCategory :
        // An elapsed daughter may close directly at a delimited
        // indication. The nominal still fills the same Amount slot
        // as when a predicate is present inside the argument span.
        relIndex > argumentStart && args.some(isElapsedRepeatReference) &&
          (semanticEnd < argumentLimit || delimitedRepeatIndication(parts, segmentEnd)))) {
    const bounds = semanticArgumentBounds(parts, argumentStart, modality || localTime ? semanticEnd : relIndex);
    for (let i = 0; i < args.length; i++) {
      const nominal = args[i], span = nominal.span;
      if (nominal.role !== AdviceArgumentRole.Object || !span || hasAdviceArgumentFacts(nominal) ||
          span.start !== offset + parts[bounds.start].sourceStart ||
          span.end !== offset + parts[bounds.endExclusive - 1].sourceEnd) continue;
      const selected = parseQuantityArgument(parts, bounds.start, bounds.endExclusive, input, offset, options);
      if (selected?.quantity?.unit && selected.span?.start === span.start && selected.span.end === span.end)
        args[i] = selected;
      break;
    }
  }
  const modifier = prefixed?.preposedModifier;
  if (modifier) pushArgument(args, {
    ...modifier.argument, span: rangeFor(parts, modifier.index, modifier.index + 1, offset)
  });
  const doseSlotTime = selectedDoseSlot?.time;
  if (doseSlotTime) {
    // The selected nominal keeps a local *target* Time. A fully registered
    // object or a coordinated/incomplete temporal suffix retains its owner.
    const { governorIndex, end, relation: eventRelation } = doseSlotTime;
    const slotText = trimSemanticText(sourceFor(parts, argumentStart, end, input));
    const objectIndex = args.findIndex(arg => unresolvedObjectArgument(arg) && arg.text === slotText);
    if (objectIndex >= 0) {
      const eventStart = governorIndex + 1;
      const time = timeArgumentFromParts(parts, eventStart, end, input, true, options, true);
      const dose = time && argumentFromParts(parts, argumentStart, governorIndex, input, AdviceArgumentRole.Object, options);
      if (time && dose?.conceptId === "medication-dose") {
        dose.span = rangeFor(parts, argumentStart, governorIndex, offset);
        args[objectIndex] = dose;
        time.relation = eventRelation;
        time.span = rangeFor(parts, eventStart, end, offset);
        pushArgument(args, time);
      }
    }
  }
  if (laterComplements) for (const companion of laterComplements) pushArgument(args, companion);
  // Orthogonal temporal-event daughters are arguments of the SAME composed
  // action, not a second medication administration. A material WITH/IN
  // relation remains the head's relation while BEFORE/AFTER is owned by the
  // event argument.
  // Not every temporal/conditional connector licenses an Activity.
  // PRN WHEN is a condition daughter, never a "when symptoms" executable
  // activity that can duplicate medication dose and schedule realization.
  const courseTemporalIndex = definition.semanticClass === "course" && duration?.span && relIndex >= 0 &&
    duration.span.end <= offset + parts[relIndex].sourceStart ? relIndex : nextRelationIndex;
  let temporalIndex = parsed.tailRelationIndex ?? courseTemporalIndex;
  let temporalRelation: AdviceRelation | undefined;
  let nextTimes: AdviceArgument[] | undefined;
  let courseCompanion: AdviceArgument | undefined;
  if (temporalIndex >= 0 || relationTimes?.length || selectedTemporalAdjunct ||
      secondaryActivityRelation && nextRelationIndex >= 0) {
    const tail = appendFrameTemporalTail(
      parts, argumentLimit, semanticEnd, input, offset, options, definition, args,
      temporalIndex, nextRelationIndex, nextRelation, relationTimes, selectedTemporalAdjunct,
      secondaryActivityRelation, duration, parsed.trailingCourse
    );
    semanticEnd = tail.semanticEnd;
    temporalIndex = tail.temporalIndex;
    temporalRelation = tail.temporalRelation;
    nextTimes = tail.nextTimes;
    courseCompanion = tail.courseCompanion;
  }
  if (duration?.span && duration.quantity && (duration.relation === AdviceRelation.Before || duration.relation === AdviceRelation.After) &&
      (relationTimes ?? nextTimes)?.some(time => time.role === AdviceArgumentRole.Time &&
        time.relation === duration!.relation && time.span && time.span.start < duration!.span!.start &&
        time.span.end === duration!.span!.end && time.quantity?.value === duration!.quantity!.value &&
        time.quantity?.unit === duration!.quantity!.unit && time.quantity?.comparator === duration!.quantity!.comparator)) {
    // The two lexical readings use the same source quantity. Keep its
    // selected Time complement; it is not a separate course or runtime.
    for (let i = args.length - 1; i >= 0; i--)
      if (args[i].role === AdviceArgumentRole.Duration && args[i].span?.start === duration.span.start &&
          args[i].span?.end === duration.span.end) args.splice(i, 1);
  }
  if (parsed.trailingCourse) pushArgument(args, parsed.trailingCourse);
  // A registered Event and the terminal Duration it cannot select are
  // two daughters of the positive measured administration. Protect the
  // provider's whole nominal and retain real trailing offsets unchanged.
  if (amount?.quantity && definitionCanRepresentPrimaryAdministration(definition) &&
      polarity !== AdvicePolarity.Negate && !parsed.trailingCourse &&
      !args.some(arg => arg.role === AdviceArgumentRole.Duration)) {
    for (let i = 0; i < args.length; i++) {
      const time = args[i];
      if (time.role !== AdviceArgumentRole.Time || !time.span || !time.relation ||
          !relationHasGrammarFeature(time.relation, "timeComplement") ||
          time.span.end !== offset + parts[semanticEnd - 1]?.sourceEnd ||
          options?.instructionConceptMap && resolveMedicationInstructionConcept(time.text, options)) continue;
      const start = partIndexForAbsoluteSourceStart(parts, time.span.start, offset);
      if (start === undefined) continue;
      const registered = eventTimingExpressionAt(parts, start);
      if (!registered) continue;
      const split = start + registered.length;
      if (split >= semanticEnd) continue;
      const possible = eventOffsetQuantityAt({ tokens: parts, options, limit: semanticEnd }, split);
      if (!possible || possible.next !== semanticEnd || licensesTrailingEventOffset(possible)) continue;
      const nominal = durationNominalAt(parts, split, semanticEnd);
      if (nominal?.span.end !== semanticEnd || !nominal.synsem.head.schedule?.duration) continue;
      const selected = timeArgumentFromParts(parts, start, split, input, false, options, false, time.relation);
      const course = durationArgumentAt(parts, split, semanticEnd, input, offset);
      if (!selected || !course?.quantity || course.span?.end !== time.span.end) continue;
      args[i] = { ...selected, relation: time.relation, span: rangeFor(parts, start, split, offset) };
      pushArgument(args, { ...course, relation: AdviceRelation.For });
      break;
    }
  }

  const coordinatedActivities = relationTimes && relationTimes.length > 1 &&
    relationTimes.every(arg => arg.role === AdviceArgumentRole.Activity && arg.relation) &&
    relationTimes.some(arg => arg.relation !== relationTimes[0].relation);
  // Each later temporal daughter retains its own governor. It cannot replace
  // the relation already selected for the head's first complement.
  // A temporal Activity can carry its own relation just like a Time.
  // Its calendar extension must not move that governor onto a bare Time.
  const independentlyGovernedTimes = args.length > 1 &&
    args.every(arg => arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Activity &&
      relationHasGrammarFeature(arg.relation, "timeComplement")) &&
    args.some(arg => arg.relation) && args.some(arg => !arg.relation);
  // A complete manner lexeme can include a relation word. Its first
  // word cannot separately govern an independent Time on this head.
  const directManner = relIndex === argumentStart && args.length === 1 &&
    args[0].role === AdviceArgumentRole.Manner && args[0].conceptId && !args[0].relation;
  const frameRelation = coordinatedActivities || independentlyGovernedTimes || directManner ||
    parsed.ownsFrameRelation || parsed.tailRelationIndex === relIndex ? undefined
    : relation ?? secondaryActivityRelation ?? (typeof bound === "object" && bound.activity
      ? bound.args[bound.args.length - 1].relation : undefined);
  if (definition.argumentParser === "preposed-duration" &&
      !args.some((arg) => arg.role === AdviceArgumentRole.Duration)) {
    return undefined;
  }
  if (parsed.semanticEnd !== undefined) semanticEnd = parsed.semanticEnd;
  // An authored duration used as displacement is not the finite Course.
  // After a selected event, only the complete separate Course can own
  // the original trailing temporal range of this measured Action.
  if (definition.definesDose && amount?.quantity && duration?.span &&
      args.some(arg => arg.role === AdviceArgumentRole.Duration && arg.span?.start === duration!.span!.start)) {
    for (const event of args) {
      if (event.role !== AdviceArgumentRole.Activity && event.role !== AdviceArgumentRole.Time &&
          event.role !== AdviceArgumentRole.MealState || !event.conceptId || !event.span ||
          duration.span.end > event.span.start) continue;
      const start = partIndexAfterAbsoluteSourceEnd(parts, event.span.end, offset);
      if (start === undefined || start >= semanticEnd) continue;
      const relation = actionArgumentRelation(key(parts[start]), definition.preferredRelationSemanticClasses);
      if (!relationHasGrammarFeature(relation, "durationComplement") &&
          !relationHasGrammarFeature(relation, "includeDuration")) continue;
      const course = durationArgumentAt(parts, start, semanticEnd, input, offset);
      if (!course?.quantity?.unit || !COURSE_DURATION_UNITS.has(course.quantity.unit) ||
          course.span?.end !== offset + parts[semanticEnd - 1].sourceEnd ||
          args.some(arg => arg.span && arg.span.end > event.span!.end)) continue;
      pushArgument(args, { ...course, relation });
      break;
    }
  }
  // A medication-course head owns its complete Duration and any selected
  // temporal companion. An unresolved activity cannot donate its duration
  // to that medication merely because it follows the same lexical head.
  let pendingEvent: TextRange | undefined;
  if (definition.semanticClass === "course" && duration?.span) {
    const bounds = semanticArgumentBounds(parts, argumentStart, semanticEnd);
    const first = parts[bounds.start], last = parts[bounds.endExclusive - 1];
    if (!first || !last) return undefined;
    if (duration.span.start !== offset + first.sourceStart) {
      const durationStart = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
      const prefix = durationStart === undefined ? undefined : semanticArgumentBounds(parts, argumentStart, durationStart);
      if (!prefix || !args.some(arg => arg !== duration && arg.span?.start === offset + first.sourceStart &&
          arg.span.end === offset + parts[prefix.endExclusive - 1].sourceEnd &&
          (arg.conceptId === "product" || arg.conceptId === "medication-dose" ||
            arg.conceptId === "medication-administration"))) return undefined;
    }
    if (duration.span.end !== offset + last.sourceEnd) {
      const afterDuration = partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset);
      if (afterDuration === undefined) return undefined;
      const tail = semanticArgumentBounds(parts, afterDuration, semanticEnd);
      const completeTimes = nextTimes?.length && nextTimes[nextTimes.length - 1].span?.end === offset + last.sourceEnd;
      const companionStart = parts[temporalIndex + 1];
      const completeCompanion = courseCompanion?.conceptId && companionStart && args.some(arg =>
        arg.conceptId === courseCompanion.conceptId && arg.relation === temporalRelation &&
        arg.span?.start === offset + companionStart.sourceStart && arg.span?.end === offset + last.sourceEnd);
      if (tail.start !== temporalIndex || !(completeTimes || completeCompanion)) {
        // A displaced Event begins before its relation. Keep the already
        // selected Duration and reserve the suffix for the native Event
        // rule instead of treating the offset as another Course duration.
        // The condition remains outside the Event; a registered soft
        // delimiter can be selected by the right time constituent.
        const softDelimiter = tail.start === afterDuration + 1 && parts[afterDuration]?.original === ",";
        if (bound || tail.start !== afterDuration && !softDelimiter || tail.start >= semanticEnd)
          return undefined;
        const measure = eventOffsetQuantityAt({ tokens: parts, options, limit: tail.endExclusive }, tail.start);
        const governor = measure?.next ?? tail.start;
        const relative = actionArgumentRelation(key(parts[governor]));
        if (governor + 1 >= tail.endExclusive || !relationHasGrammarFeature(relative, "timeComplement") ||
            measure && relative !== AdviceRelation.Before && relative !== AdviceRelation.After) return undefined;
        pendingEvent = rangeFor(parts, tail.start, tail.endExclusive, offset);
        let write = 0;
        for (const argument of args) {
          const span = argument.span;
          if (span && span.end > pendingEvent.start) {
            // An unknown Activity is a provisional spelling over this
            // unsolved tail, not a second independently selected argument.
            const unresolved = argument.role === AdviceArgumentRole.Activity &&
              !hasAdviceArgumentFacts({ ...argument, relation: undefined });
            if (span.start < pendingEvent.start || argument.role !== AdviceArgumentRole.Time && !unresolved) return undefined;
          } else args[write++] = argument;
        }
        args.length = write;
        semanticEnd = afterDuration;
      }
    }
  }
  // A procedural Repeat can accept an Amount without defining a
  // Dose. Its measured Object, like a modal Repeat's, fills the one
  // nominal slot. Preserve the embedded measure for quantity review.
  // An independent dose-defining head retains its Amount valence.
  let ownsAmount = parsed.ownsAmount;
  let possibleRepeatAmount: AdviceArgument | undefined;
  if (!ownsAmount && definition.semanticClass === "repeat" && (modality || !definition.definesDose) &&
      amount?.quantity?.unit && amount.span && !definition.argumentParserConfig?.directObjectRole &&
      !definition.argumentParserConfig?.directObjectCategory && args.length) {
    const object = args[0];
    // A code on the whole phrase takes precedence over its parts.
    // Otherwise preserve the head code and amount in authored order.
    const whole = object.coding && object.span && object.span.start <= amount.span.start &&
      amount.span.end <= object.span.end && repeatObject(object);
    const selected = whole ? undefined : embeddedRepeatMeasure(object, parts, argumentStart, input, options, amount);
    if (whole || selected) {
      ownsAmount = true;
      possibleRepeatAmount = amount;
    }
    const head = selected?.head;
    if (head) {
      const noun = { role: "head" as const, text: head.text, coding: head.coding };
      const measure = { role: "amount" as const, text: amount.text };
      args[0] = { ...object, components: amount.span.start === object.span?.start ? [measure, noun] : [noun, measure] };
    }
  }
  let directDoseNominal: HpsgInstructionDirective["directDoseNominal"];
  // A selected unit-bearing Amount at the right edge is an independent
  // valence argument, not part of an otherwise uncoded direct noun.
  // Preserve any meaning already authored by a complete typed Object.
  if (!ownsAmount && amount?.quantity?.unit && amount.span && !polarity && !modality &&
      definitionCanRepresentPrimaryAdministration(definition) && definition.administrationMethod &&
      !definition.argumentParserConfig?.directObjectCategory && !definition.argumentParserConfig?.directObjectRole) {
    const object = args[0];
    if (object?.role === AdviceArgumentRole.Object && !object.relation && object.span &&
        !hasAdviceArgumentFacts(object) && !object.sourceId && !object.sourceExtensions?.length &&
        object.span.start === offset + parts[argumentStart]?.sourceStart &&
        object.span.start < amount.span.start && object.span.end >= amount.span.end) {
      const at = partIndexForAbsoluteSourceStart(parts, amount.span.start, offset);
      let supportsNoun = at !== undefined && unregisteredMediumNoun(parts, argumentStart, at, options, routeEndAt);
      // A complete registered Route following the Amount is a separate
      // daughter; it is not part of the measured direct nominal.
      if (supportsNoun && object.span.end > amount.span.end) {
        const after = partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, offset, argumentStart);
        const routeEnd = after === undefined ? undefined : routeEndAt?.(after, false);
        // A registered dosage form still owns its original Method/Amount
        // path. It is not an opaque named Object followed by its own dose.
        const form = canonicalTokenRange(parts, argumentStart, at!);
        supportsNoun = routeEnd !== undefined && offset + parts[routeEnd - 1]?.sourceEnd === object.span.end &&
          getDoseUnitKind(normalizeUnit(form, options)) !== "counted_presentation" && !productRouteHint(form);
      }
      let hasHead = false;
      for (let index = argumentStart; supportsNoun && index < at!; index++) {
        const word = key(parts[index]);
        // A registered per-dose introducer is part of the measurement
        // boundary. It cannot turn the preceding Site into a direct Object.
        if (SUPPLEMENTAL_DOSE_MODIFIERS.has(word) || DOSE_COMPARATOR_PREFIXES.has(word) ||
            DOSE_PER_TARGET_NOMINAL_PREFIXES.has(word) || isPerDoseMarker(word) ||
            actionArgumentRelation(word)) supportsNoun = false;
        else if (!INSTRUCTION_NOMINAL_ARTICLES.has(word)) hasHead = true;
      }
      const noun = supportsNoun && hasHead && argumentFromParts(parts, argumentStart, at!, input, undefined, options);
      const end = at !== undefined ? parts[at - 1]?.sourceEnd : undefined;
      if (noun && noun.role === AdviceArgumentRole.Object && !noun.quantity && !noun.relation && end !== undefined &&
          !actionHasResolvedSiteBefore(parts, actionIndex, at!, options, argumentStart)) {
        const selected = { ...noun, span: { start: object.span.start, end: offset + end } };
        args[0] = selected;
        directDoseNominal = { object: selected, amount };
      }
    }
  }
  // A selected direct Amount occupies the Repeat's nominal slot,
  // before its elapsed complement, just like the untyped Object.
  if (!ownsAmount && amount?.span && definition.semanticClass === "repeat" &&
      args.length === 1 && isElapsedRepeatReference(args[0]) && args[0].span &&
      amount.span.end <= args[0].span.start) args.unshift(amount);
  else if (!ownsAmount) pushArgument(args, amount);
  if (bound && typeof bound !== "number") {
    // A selected terminal adjunct follows the complete nominal. Include
    // both in the predicate's contextual coding and in its lexical span.
    if (semanticEnd !== bound.start) return;
    if (argumentStart === bound.start) {
      if (args.length) return;
    } else {
      if (args.length !== 1) return;
      const argument = args[0], nominal = bound.nominal;
      if (nominal) {
        if (argument.role !== nominal.role) return;
        if (nominal.role === AdviceArgumentRole.Substance) {
          if (!selectedMaterialNominal(argument) || argument.quantity || argument.relation ||
              nominal.conceptId && argument.conceptId !== nominal.conceptId) return;
        } else if (nominal.conceptId ? argument.conceptId !== nominal.conceptId : !argument.coding?.code) return;
        // The same registered noun now has its exact extent before the adjunct.
        if (!argument.span && argument.text === sourceFor(parts, argumentStart, bound.start, input))
          argument.span = rangeFor(parts, argumentStart, bound.start, offset);
      } else if (!repeatObject(argument) && !repeatMedicationReference(argument) &&
          !(argument.role === AdviceArgumentRole.Amount && argument.quantity?.unit)) return;
      if (argument.span ? argument.span.end !== offset + parts[bound.start - 1].sourceEnd
          : !repeatMedicationReference(argument)) return;
    }
    for (const adjunct of bound.args) args.push(adjunct);
    semanticEnd = segmentEnd;
  } else if (authoredBoundStart !== undefined && semanticEnd === authoredBoundStart) {
    // Keep the complete unresolved time reference. Its local number cannot
    // become a free-standing duration. Earlier typed daughters stay separate.
    const bounds = semanticArgumentBounds(parts, authoredBoundStart, segmentEnd);
    const relation = actionArgumentRelation(key(parts[bounds.start]));
    const text = sourceFor(parts, bounds.start + 1, bounds.endExclusive, input);
    pushArgument(args, { role: AdviceArgumentRole.Time, relation, text,
      span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) });
    semanticEnd = bounds.endExclusive;
  }
  // A registered relational compound can entail a second typed daughter
  // even when a language realizes both meanings as ONE lexical constituent.
  // Compose its declared semantics once, rather than requiring a duplicated
  // "before ..." phrase to survive multilingual text reparse.
  for (const owner of [...args]) {
    const implication = owner.conceptId
      ? getMedicationInstructionConcept(owner.conceptId)?.impliedArgument : undefined;
    if (!implication || args.some((item) =>
      item.role === implication.role &&
      item.conceptId === implication.conceptId &&
      item.relation === implication.relation
    )) continue;
    const inferred = internalArgument(implication.conceptId,
      getMedicationInstructionConcept(implication.conceptId)?.display ?? owner.text, options);
    if (!inferred || inferred.role !== implication.role) continue;
    pushArgument(args, {
      ...inferred,
      relation: implication.relation,
      span: owner.span ? { ...owner.span } : undefined
    });
  }

  const codings = [
    ...medicationInstructionActionCodings(definition),
    ...medicationInstructionActionContextualCodings(definition, args)
  ];
  const lexicalSpan = rangeFor(parts, segmentStart, semanticEnd, offset);
  let span = trimActionRange(input, lexicalSpan, offset);
  const earliestArgumentStart = args.reduce((minimum, arg) =>
    arg.span ? Math.min(minimum, arg.span.start) : minimum, span.start);
  if (earliestArgumentStart < span.start) {
    span = trimActionRange(input, { start: earliestArgumentStart, end: span.end }, offset);
  }
  // Keep the complete selected argument inside its governor. A unit
  // or month abbreviation can own its period, and a delimited nominal
  // can own its matching close. Keep exterior clause delimiters outside.
  if (span.end < lexicalSpan.end) {
    const close = input[lexicalSpan.end - offset - 1];
    const open = close === "}" ? "{" : close === "]" ? "[" : close === ")" ? "(" : undefined;
    const terminal = parts[semanticEnd - 1];
    // Preserve punctuation inside the last actual Time lexeme, not a
    // standalone separator closing the clause. Otherwise the selected
    // argument would extend past the Action that owns it.
    const terminalIsInternal = terminal && terminal.sourceEnd + offset === lexicalSpan.end &&
      terminal.sourceStart + offset < span.end;
    for (const arg of args) {
      if (arg.span?.end !== lexicalSpan.end) continue;
      if (arg.quantity || close === "." && arg === boundedDose?.time || close === "." &&
          arg.role === AdviceArgumentRole.Time && (terminalIsInternal &&
            arg.span.start <= terminal.sourceStart + offset || typeof bound === "object" && bound.args.indexOf(arg) >= 0) ||
          open && input[arg.span.start - offset] === open) {
        span.end = lexicalSpan.end;
        break;
      }
    }
  }
  // Optional procedural actions retain their lexical warning force. A
  // licensed affirmative administration takes the action's own force instead.
  const prefixForce = prefixed?.force === AdviceForce.Warning &&
    polarity !== AdvicePolarity.Negate && definitionCanRepresentPrimaryAdministration(definition)
    ? undefined : prefixed?.force;
  // The matched lexeme retains its own head even when several aliases
  // normalize to one Action. Keep that label with the selected predicate.
  const prohibition = polarity === AdvicePolarity.Negate && actionMatch.length === 1
    ? bareProhibitionWording(definition, parts[actionIndex].lower, args) : undefined;
  const frame: AdviceFrame = {
    force: prefixForce ?? (polarity === AdvicePolarity.Negate
      ? AdviceForce.Warning
      : modality === AdviceModality.Should
        ? AdviceForce.Instruction
        : definition.defaultForce ?? AdviceForce.Sequence),
    polarity,
    modality,
    predicate: {
      lemma: definition.code,
      semanticClass: definition.semanticClass,
      display: definition.display,
      i18n: prohibition ? { ...definition.i18n, ...prohibition } :
        definition.i18n ? { ...definition.i18n } : undefined,
      realizer: definition.realizer,
      realizerConfig: cloneMedicationInstructionActionRealizerConfig(definition.realizerConfig),
      codings,
      semanticComponents: medicationInstructionActionSemanticComponentsForArgs(definition, args)
    },
    relation: frameRelation,
    args,
    span,
    sourceText: input.slice(span.start - offset, span.end - offset),
    sequenceIndex
  };
  if (medicationInstructionActionTypedWithholdingTarget(definition, args) === true)
    refineMedicationInstructionWithholdingSense(frame, definition);
  // The registered dose-capable head retains its measured WITH alternative
  // without changing the Material reading. Only an actual administration
  // construction can select this Amount; elapsed procedures keep the nominal.
  let accompanimentAmounts: Array<NonNullable<HpsgInstructionDirective["accompanimentAmounts"]>[number]> | undefined;
  if (definition.definesDose && definition.acceptsAmount && definition.argumentParser === "site-relation" &&
      !args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity)) {
    for (const nominal of args) {
      if (!nominal.quantity || !nominal.span || nominal.relation !== AdviceRelation.With ||
          nominal.role !== AdviceArgumentRole.Substance && nominal.role !== AdviceArgumentRole.Material) continue;
      const start = partIndexForAbsoluteSourceStart(parts, nominal.span.start, offset);
      const end = partIndexAfterAbsoluteSourceEnd(parts, nominal.span.end, offset);
      const amount = start === undefined || end === undefined ? undefined
        : parseQuantityArgument(parts, start, end, input, offset, options);
      if (amount?.span && nominal.span.start <= amount.span.start && amount.span.end <= nominal.span.end)
        (accompanimentAmounts ??= []).push({ amount, nominal, sourceRange: nominal.span });
    }
  }
  if (prefixed?.preposedTheme) {
    const bounds = prefixed.preposedTheme;
    const theme = argumentFromParts(parts, bounds.start, bounds.end, input, undefined, options);
    if (theme) {
      const selected = composePreposedContactTheme(frame, {
        ...theme, span: rangeFor(parts, bounds.start, bounds.end, offset)
      });
      return selected ? { frame: selected, accompanimentAmounts } : undefined;
    }
  }
  return { frame, pendingEvent, accompanimentAmounts, possibleRepeatAmount, directDoseNominal, rateMaterial: parsed.rateMaterial };
}

interface PrefixedActionMatch {
  actionIndex: number;
  match: ActionMatch;
  explicitDirective?: true;
  polarity?: AdvicePolarity;
  modality?: AdviceModality;
  force?: AdviceForce;
  preposedTheme?: { start: number; end: number };
  preposedModifier?: { index: number; argument: AdviceArgument };
  requiresCoordination?: true;
}

function directivePrefixMatches(parts: Lexeme[], index: number, prefix: (typeof ACTION_DIRECTIVE_PREFIXES)[number]): boolean {
  return prefix.parts.every((part, offset) => key(parts[index + offset]) === part);
}

/** Omitted affirmative heads can only be shared across a licensed
 * negative prefix followed by a locative, never an explicit second verb. */
export function negativeLocativeAt(parts: Lexeme[], start: number) {
  for (const prefix of DIRECTIVES_BY_FIRST.get(key(parts[start])) ?? []) {
    if (!prefix.requiresCoordination || prefix.polarity !== AdvicePolarity.Negate ||
        !directivePrefixMatches(parts, start, prefix)) continue;
    const relationStart = start + prefix.parts.length;
    const relation = resolveActionRelationSurface(key(parts[relationStart]));
    if (relation && relationHasSemanticClass(relation, "locative")) return { relation, relationStart };
  }
  return undefined;
}

type ActionDirectiveSelection = Omit<PrefixedActionMatch, "match"> & { match?: ActionMatch };

// Lexical admission consults only declarations. Construct the argument
// once in its governor, after the full extent has been selected.
// A registered site or advice term blocks an opaque reading but cannot
// substitute for a medication concept's declared participant role.
function declaredNominalRole(
  parts: Lexeme[], start: number, end: number, input: string, options?: ParseOptions,
  medium?: NonNullable<AdviceArgument["components"]>[number]
): AdviceArgumentRole | null | undefined {
  const text = medium?.text ?? sourceFor(parts, start, end, input);
  const canonical = canonicalTokenRange(parts, start, end);
  const head = resolveMedicationInstructionConcept(text, options) ??
    (text !== canonical ? resolveMedicationInstructionConcept(canonical, options) : undefined);
  if (head) {
    if (medium && (head.role === AdviceArgumentRole.Substance || head.role === AdviceArgumentRole.Material))
      medium.coding = argumentFromConceptDefinition(head, text).coding;
    return head.role;
  }
  const site = normalizeBodySiteKey(medium ? withoutBodySiteNominalArticles(text) : text);
  if (lookupBodySiteDefinition(options?.siteCodeMap, site) || DEFAULT_BODY_SITE_SNOMED[site] ||
      resolveAdviceNominalArgument(canonical, text)) return null;
  return undefined;
}

/** A nominal governor does not turn an objectless relational complement
 * into a separate imperative merely because its noun also names an action. */
function actionCandidateIsNominalComplement(
  parts: Lexeme[],
  index: number,
  governor: ActionDefinition | undefined,
  options?: ParseOptions,
  argumentStart = index,
  input?: string,
  end = parts.length,
  actionStart?: number,
  candidateEnd?: number
): boolean {
  // A procedural Object can carry a compound location whose internal
  // word also names an Action. Preserve the whole argument at this head.
  // An independent measured command, a known Site or an explicit link
  // retains its own boundary. The other lexical head remains available.
  if (input !== undefined && candidateEnd !== undefined && governor?.procedural &&
      index >= argumentStart + 3 && parts[index - 1].sourceEnd === parts[index].sourceStart) {
    for (let i = index - 1; i > argumentStart; i--) {
      const token = key(parts[i]);
      const relation = resolveActionRelationSurface(token);
      if (relation) {
        if (i + 1 === index || !relationHasSemanticClass(relation, "locative") ||
            actionDirectiveLicenseAt(parts, index) ||
            explicitDoseLexicalEnd(parts, candidateEnd, options, end) !== undefined) break;
        if (declaredNominalRole(parts, i + 1, index, input, options) !== undefined) break;
        const object = declaredNominalRole(parts, argumentStart, i, input, options);
        if (object !== undefined) {
          if (object === AdviceArgumentRole.Object || object === AdviceArgumentRole.Theme) return true;
          break;
        }
        for (let k = argumentStart; k < i; k++) {
          if (parts[k].kind !== LexKind.Word || getPrimarySiteMeaningCandidate(parts[k]) ||
              hasEventTimingMeaning(parts[k]) || ACTION_COORDINATION_CONNECTORS.has(key(parts[k]))) return false;
        }
        return true;
      }
      if (parts[i].kind !== LexKind.Word || parts[i].sourceEnd !== parts[i + 1].sourceStart ||
          getPrimarySiteMeaningCandidate(parts[i]) || hasEventTimingMeaning(parts[i]) ||
          ACTION_SEQUENCE_MARKERS.has(token) || coordinationConnectorKind(token) !== "unknown") break;
    }
  }
  // The registered owner can select the whole direct Substance, without
  // excluding the same surface word's independently authored Action.
  if (input !== undefined && governor?.continuationLicenses?.length && index === argumentStart &&
      candidateEnd === index + 1 && candidateEnd < end && parts[candidateEnd].kind === LexKind.Word &&
      !actionAtDirectiveBoundary(parts, candidateEnd) &&
      (candidateEnd + 1 === end || isPunctuation(key(parts[candidateEnd + 1])) ||
        actionArgumentRelation(key(parts[candidateEnd + 1]))) &&
      modifiedMaterial(parts, index, candidateEnd + 1, input, options, governor)) return true;
  // The direct nominal's article needs a head. A word that also names
  // a procedure can fill this slot before a boundary or a governed
  // relation. A fresh directive or a head taking its own amount cannot.
  if (input !== undefined && actionStart !== undefined && governor?.acceptsAmount && index === argumentStart + 1) {
    const following = key(parts[index + 1]);
    if (index + 1 === end || isPunctuation(following) || ACTION_COORDINATION_CONNECTORS.has(following) ||
        ACTION_SEQUENCE_MARKERS.has(following) || actionArgumentRelation(following)) {
      const determined = INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[argumentStart])) ||
        determinedObjectNominal(sourceFor(parts, argumentStart, index + 1, input),
          sourceFor(parts, actionStart, argumentStart, input), options).qualifier?.head === parts[index].original;
      if (determined) {
        const nominal = argumentFromParts(parts, argumentStart, index + 1, input, AdviceArgumentRole.Object, options);
        if (nominal?.role === AdviceArgumentRole.Object || nominal?.role === AdviceArgumentRole.Substance ||
            nominal?.role === AdviceArgumentRole.Material || nominal?.role === AdviceArgumentRole.Theme) return true;
      }
    }
  }
  if (governor?.semanticClass !== "avoidance" || governor.argumentParser !== "object-duration") return false;
  const previous = parts[index - 1];
  // A direct Activity may select its own measure. At a list boundary only
  // the declared nominal forms continue that object. A verbal alias still
  // introduces a command, even when it names the same registered concept.
  if (input !== undefined && (index === argumentStart ||
      ACTION_COORDINATION_CONNECTORS.has(key(previous)) || key(previous) === ",")) {
    const surface = key(parts[index]);
    const nominal = resolveMedicationInstructionConcept(surface, options);
    if (nominal?.role === AdviceArgumentRole.Activity &&
        (index === argumentStart || (nominal.verbalAliases?.indexOf(surface) ?? -1) < 0)) return true;
    // An ambiguous substance word can close a typed nominal list before
    // its Duration. An administered Amount or a new object cannot satisfy
    // that complement. Keep the independent head in the lexical inventory.
    if (nominal?.role === AdviceArgumentRole.Substance && index > argumentStart) {
      const after = index + 1;
      const durationStart = after < end && DURATION_LEAD_TOKENS.has(key(parts[after])) ? after + 1 : after;
      if ((after === end || durationStart < end && durationArgumentAt(parts, durationStart, end, input, 0)) &&
          coordinatedTypedArgumentFromParts(parts, argumentStart, after, input, options)?.role === AdviceArgumentRole.Substance)
        return true;
    }
  }
  // A later nominal head can follow a modifier or a preceding noun. An
  // explicit coordinator still introduces its own possible directive.
  if (index > argumentStart && (previous?.kind !== "WORD" ||
      ACTION_COORDINATION_CONNECTORS.has(key(previous)) || ACTION_SEQUENCE_MARKERS.has(key(previous)))) return false;
  const candidate = actionMatchAt(parts, index, options);
  if (candidate?.definition.argumentParser !== "object-duration") return false;
  const next = parts[index + candidate.length];
  // This candidate has no direct object of its own. Its registered argument
  // relation can qualify the complete nominal just as a terminal boundary can;
  // it does not supply a recipient for an independent command.
  return !next || isPunctuation(key(next)) ||
    ACTION_COORDINATION_CONNECTORS.has(key(next)) || ACTION_SEQUENCE_MARKERS.has(key(next)) ||
    Boolean(actionArgumentRelation(key(next)));
}

/** A selected local modifier can precede the same registered procedural head
 * with or without an overt directive. Whole action phrases retain priority. */
function preposedActionModifierAt(parts: Lexeme[], index: number, options?: ParseOptions) {
  const modifier = resolveMedicationInstructionConcept(key(parts[index]), options);
  return modifier?.role === AdviceArgumentRole.Manner ||
    modifier?.role === AdviceArgumentRole.Time && modifier.code === "immediacy" ? modifier : undefined;
}

function prefixedActionAt(parts: Lexeme[], index: number, options?: ParseOptions,
  retainUnknown?: false, coordinated?: boolean): PrefixedActionMatch | undefined;
function prefixedActionAt(parts: Lexeme[], index: number, options: ParseOptions | undefined,
  retainUnknown: true, coordinated?: boolean): ActionDirectiveSelection | undefined;
function prefixedActionAt(
  parts: Lexeme[],
  index: number,
  options?: ParseOptions,
  retainUnknown = false,
  coordinated = false
): ActionDirectiveSelection | undefined {
  let unresolved: ActionDirectiveSelection | undefined;
  // The selected product can be the subject of a following modal effect.
  // Check its registered identity only beside an existing directive prefix.
  const productSubject = ACTION_MODAL_DIRECTIVE_LEADS.has(key(parts[index + 1])) &&
    resolveMedicationInstructionConcept(key(parts[index]), options)?.code === "product";
  const prefixStart = productSubject || ACTION_DIRECTIVE_SUBJECTS.has(key(parts[index])) ? index + 1 : index;
  const prefixes = DIRECTIVES_BY_FIRST.get(key(parts[prefixStart]));
  if (prefixes) for (const prefix of prefixes) {
    if (prefix.requiresCoordination && !coordinated && !ACTION_COORDINATION_CONNECTORS.has(key(parts[index - 1])) &&
        !LIST_SEPARATORS.has(key(parts[index - 1]))) continue;
    if (!directivePrefixMatches(parts, prefixStart, prefix)) continue;
    const complementStart = prefixStart + prefix.parts.length;
    let actionIndex = prefix.complement === "contact-clause"
      ? complementStart + 1 : complementStart;
    let match = actionMatchAt(parts, actionIndex, options, false, complementStart,
      prefix.polarity === AdvicePolarity.Negate);
    let preposedModifier: PrefixedActionMatch["preposedModifier"];
    if (!match && !prefix.complement) {
      const modifier = preposedActionModifierAt(parts, actionIndex, options);
      const modified = modifier && actionMatchAt(parts, actionIndex + 1, options, false, complementStart,
        prefix.polarity === AdvicePolarity.Negate);
      if (modifier && modified?.definition.procedural) {
        preposedModifier = { index: actionIndex, argument: argumentFromConceptDefinition(modifier,
          parts[actionIndex].sourceText ?? parts[actionIndex].original) };
        actionIndex++;
        match = modified;
      }
    }
    if (prefix.complement === "activity" && (!directivePrefixIsLicensed(parts, prefixStart, prefix) ||
        (match?.definition.activityAliases?.indexOf(normalizeActionSurface(key(parts[actionIndex]))) ?? -1) < 0)) continue;
    if (!match) {
      // A complete negative directive prefix at its own boundary can retain
      // unknown wording; it cannot supply an invented action definition.
      if (retainUnknown && !unresolved && prefix.polarity === AdvicePolarity.Negate &&
          !prefix.complement && parts[actionIndex]?.kind === "WORD" &&
          directivePrefixIsLicensed(parts, prefixStart, prefix))
        unresolved = { actionIndex, explicitDirective: true, polarity: prefix.polarity, modality: prefix.modality, force: prefix.force };
      continue;
    }
    if (productSubject && (!prefix.modality || match.definition.semanticClass !== "effect")) continue;
    const nominalGovernor = actionMatchAt(parts, prefixStart, options);
    if (nominalGovernor?.length === prefix.parts.length &&
        actionCandidateIsNominalComplement(parts, actionIndex, nominalGovernor.definition, options)) continue;
    if (prefix.complement === "contact-clause") {
      // The locale lexicon supplies one complete nominal constituent. Do not
      // search across unknown prose or a separate action for a contact head.
      const theme = resolveMedicationInstructionConcept(key(parts[complementStart]), options);
      if (!theme || !licensesPreposedContactTheme(theme.role, match.definition.semanticClass)) continue;
    }
    return {
      actionIndex,
      match,
      // A coordinated nominalizer supplies no directive of its own.
      explicitDirective: prefix.requiresCoordination && !prefix.polarity && !prefix.modality && !prefix.force
        ? undefined : true,
      polarity: prefix.polarity,
      modality: prefix.modality,
      force: prefix.force,
      ...(preposedModifier ? { preposedModifier } : {}),
      ...(prefix.requiresCoordination ? { requiresCoordination: true } : {}),
      ...(prefix.complement === "contact-clause"
        ? { preposedTheme: { start: complementStart, end: actionIndex } } : {})
    };
  }
  // A registered subject also selects a bare finite action. Keep the subject
  // with that head without assigning modal force or explicit directive polarity.
  if (!productSubject && prefixStart > index) {
    const match = actionMatchAt(parts, prefixStart, options);
    if (match) return { actionIndex: prefixStart, match };
  }
  // A complete registered modifier immediately before a procedure belongs
  // to that action, including across coordination. Retain the selected typed
  // daughter so its meaning and source survive the same frame/wire owners.
  const modifier = preposedActionModifierAt(parts, index, options);
  // A following directive head keeps its own polarity and complement. It
  // cannot absorb a preceding action's postposed Manner as a bare procedure.
  if (modifier && !NEGATIVE_ACTION_DIRECTIVE_LEADS.has(key(parts[index + 1]))) {
    const match = actionMatchAt(parts, index + 1, options);
    // A delimited command with its own overt object can also take
    // a preposed onset. Its own frame must still select the object.
    const object = match && index + 1 + match.length;
    const directed = object !== undefined && modifier.role === AdviceArgumentRole.Time && index > 0 &&
      isPunctuation(key(parts[index - 1])) && LIST_SEPARATORS.has(key(parts[index - 1])) &&
      INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[object])) &&
      !medicationAmountAt({ tokens: parts, options, limit: parts.length }, object)?.unit;
    if (match && (match.definition.procedural || directed) && !actionMatchAt(parts, index, options)) return {
      actionIndex: index + 1, match,
      preposedModifier: { index, argument: argumentFromConceptDefinition(modifier,
        parts[index].sourceText ?? parts[index].original) }
    };
  }
  return unresolved;
}

/** A consequent may select a local Time or Manner before its head. Use
 * the directive's actual complement selection, including provider concepts.
 * A bare modifier inside the predicate supplies no directive boundary. */
export function selectedConsequentPrefixAt(
  parts: Lexeme[], head: number, minimumSource: number, options?: ParseOptions
) {
  const direct = guardConsequentPrefixAt(parts, head, minimumSource);
  if (direct.start !== head || !head || parts[head - 1].sourceStart < minimumSource) return direct;
  const modified = guardConsequentPrefixAt(parts, head - 1, minimumSource);
  const sequence = ACTION_SEQUENCE_MARKERS.has(key(parts[modified.start]));
  if (!sequence && !modified.prefix) return direct;
  const selected = prefixedActionAt(parts, sequence ? modified.start + 1 : modified.start, options);
  return selected?.actionIndex === head && selected.preposedModifier?.index === head - 1 &&
    (!modified.prefix || actionDirectiveLicenseAt(parts, head - 1) === true) ? modified : direct;
}

/** A bounded predicate can describe inability to perform a registered
 * administration. Reuse the same modal/action valence as directive selection. */
export function isNegativeAdministrationAbility(parts: Lexeme[], options?: ParseOptions): boolean {
  const start = ACTION_DIRECTIVE_SUBJECTS.has(key(parts[0])) ? 1 : 0;
  if (!NEGATIVE_ACTION_DIRECTIVE_LEADS.has(key(parts[start]))) return false;
  const directive = prefixedActionAt(parts, 0, options);
  if (directive?.polarity !== AdvicePolarity.Negate ||
      (directive.modality !== AdviceModality.Can && directive.modality !== AdviceModality.Could)) return false;
  const action = directive.match.definition;
  return Boolean(action.primaryAdministrationHead || action.definesDose && action.administrationMethod);
}

/** An overt, licensed directive prefix can close a fronted advice condition. */
export function actionFrameHasExplicitDirective(
  parts: Lexeme[], frame: AdviceFrame, options?: ParseOptions
): boolean {
  const start = parts.findIndex(part => part.sourceStart === frame.span.start);
  const prefixed = start < 0 ? undefined : prefixedActionAt(parts, start, options);
  return prefixed !== undefined && actionDirectiveLicenseAt(parts, prefixed.actionIndex) === true;
}

/** Preserve the lexical daughter while the conditional owner selects whether
 * its modal predicate belongs to an antecedent or an independent directive. */
export function actionFrameHasEmbeddedModal(
  parts: Lexeme[], frame: AdviceFrame, options?: ParseOptions
): boolean {
  if (frame.modality === undefined) return false;
  const start = parts.findIndex(part => part.sourceStart === frame.span.start);
  const prefixed = start < 0 ? undefined : prefixedActionAt(parts, start, options);
  return prefixed !== undefined && actionDirectiveLicenseAt(parts, prefixed.actionIndex) === false;
}

function negatedActionAt(
  parts: Lexeme[],
  index: number,
  options?: ParseOptions
): PrefixedActionMatch | undefined {
  const match = prefixedActionAt(parts, index, options);
  return match?.polarity === AdvicePolarity.Negate ? match : undefined;
}

function actionCandidateIsDoseUnit(
  parts: Lexeme[],
  index: number,
  options?: ParseOptions
): boolean {
  const current = parts[index];
  const previous = parts[index - 1];
  if (!current || !previous) return false;
  if (previous.kind !== "NUMBER" && previous.kind !== "NUMBER_RANGE") return false;
  return Boolean(normalizeUnit(key(current), options));
}

const ACTION_DIRECTIVE_BOUNDARY_PREFIXES = ACTION_DIRECTIVE_PREFIXES
  .filter(prefix => !prefix.requiresDirectiveBoundary || prefix.polarity === AdvicePolarity.Negate);
const ACTION_DIRECTIVE_BOUNDARIES = new Set(
  ACTION_DIRECTIVE_BOUNDARY_PREFIXES.map(prefix => prefix.parts[0])
);

interface PreposedActionRelation {
  relation: AdviceRelation;
  relationIndex: number;
  targetStart: number;
  targetEnd: number;
  calendar?: true;
}

function preposedActionRelation(
  parts: Lexeme[],
  cursor: number,
  actionStart: number,
  withholding: boolean,
  options?: ParseOptions
): PreposedActionRelation | undefined {
  // A fronted qualifier belongs to the same instruction as its action.
  // Keep an earlier sentence's calendar with its already selected regimen.
  for (let index = actionStart - 1; index >= cursor; index--) {
    const opensPreposedRelation = parts[index].original === "," &&
      resolveActionRelationSurfaceByGrammarFeature(key(parts[index + 1]), "preposedAction");
    if (/^[;.!?]$/u.test(parts[index].original) || opensPreposedRelation) {
      cursor = index + 1;
      break;
    }
  }
  if (cursor >= actionStart) return undefined;
  const relation = resolveActionRelationSurfaceByGrammarFeature(
    key(parts[cursor]),
    "preposedAction"
  );
  if (relation && cursor + 1 < actionStart) {
    const bounds = semanticArgumentBounds(parts, cursor + 1, actionStart);
    if (bounds.start < bounds.endExclusive) return {
      relation, relationIndex: cursor, targetStart: bounds.start, targetEnd: bounds.endExclusive
    };
  }
  if (!withholding) return undefined;
  const bounds = semanticArgumentBounds(parts, cursor, actionStart);
  // The intervening unowned gap can contain the standing dose's course bound.
  // Only a complete adjacent calendar nominal is a fronted action qualifier.
  for (let index = bounds.start; index < bounds.endExclusive; index++) {
    const on = resolveActionRelationSurface(key(parts[index])) === AdviceRelation.On;
    const targetStart = index + (on ? 1 : 0);
    const calendar = weekdayNominalAt({ tokens: parts, options, limit: bounds.endExclusive }, targetStart);
    if (calendar?.end === bounds.endExclusive) return {
      relation: AdviceRelation.On, relationIndex: index, targetStart,
      targetEnd: bounds.endExclusive, calendar: true
    };
  }
  return undefined;
}

export interface PreposedActionDaughters {
  head: TextRange;
  complements: readonly AdviceArgument[];
}
const PREPOSED_ACTION_DAUGHTERS = new WeakMap<AdviceFrame, PreposedActionDaughters>();

/** Source daughters chosen with the lexical action candidate, before chart admission. */
export function preposedActionDaughters(frame: AdviceFrame): PreposedActionDaughters | undefined {
  return PREPOSED_ACTION_DAUGHTERS.get(frame);
}

function attachPreposedActionRelation(
  frame: AdviceFrame,
  attachment: PreposedActionRelation,
  parts: Lexeme[],
  sourceText: string,
  baseOffset: number,
  options?: ParseOptions
): void {
  if (frame.relation !== undefined && !attachment.calendar) return;
  const head = { ...frame.span }, originalArguments = new Set(frame.args);
  frame.relation ??= attachment.relation;
  // The selected calendar nominal owns its complete coordination, just as
  // the same weekday complement does after the withholding predicate.
  const calendar = attachment.calendar
    ? timeArgumentFromParts(parts, attachment.targetStart, attachment.targetEnd, sourceText, true, options) : undefined;
  const times = calendar
    ? [{ ...calendar, relation: attachment.relation,
      span: rangeFor(parts, attachment.targetStart, attachment.targetEnd, baseOffset) }]
    : timeArgumentsFromParts(parts, attachment.targetStart, attachment.targetEnd,
      sourceText, baseOffset, attachment.relation, attachment.targetEnd, options);
  const fallbackRole = relationHasGrammarFeature(attachment.relation, "activityFallback")
    ? AdviceArgumentRole.Activity
    : undefined;
  if (times) for (const time of times) pushArgument(frame.args, time);
  else pushArgument(frame.args, governedActionComplement(argumentFromParts(parts, attachment.targetStart,
    attachment.targetEnd, sourceText, fallbackRole, options), attachment.relation,
    rangeFor(parts, attachment.targetStart, attachment.targetEnd, baseOffset)));
  const first = parts[attachment.relationIndex];
  if (!first) return;
  frame.span.start = baseOffset + first.sourceStart;
  frame.sourceText = sourceText.slice(first.sourceStart, frame.span.end - baseOffset);
  const complements = frame.args.filter(argument => !originalArguments.has(argument));
  if (complements.length) PREPOSED_ACTION_DAUGHTERS.set(frame, { head, complements });
}

const ACTION_TAIL_PHRASE_TOKEN_CACHE = new WeakMap<object, string[][]>();

function actionTailPhraseTokens(phrases: ReadonlySet<string>): string[][] {
  const key = phrases as unknown as object;
  const cached = ACTION_TAIL_PHRASE_TOKEN_CACHE.get(key);
  if (cached) return cached;
  const tokens = Array.from(phrases, (phrase) => phrase.split(/\s+/).filter(Boolean));
  ACTION_TAIL_PHRASE_TOKEN_CACHE.set(key, tokens);
  return tokens;
}

/** An overt indication can stand alone or take a complete registered
 * reason. It cannot consume an outstanding duration or another adjunct. */
export const signedLocalIndicationAlternative = new WeakMap<AdviceFrame, AdviceFrame>();

function completeSiteIndication(parts: Lexeme[], start: number, index: number, end: number,
  input: string, options?: ParseOptions): boolean {
  let reason = index + 1;
  if (!PRN_LEADS.has(key(parts[index]))) {
    if (reason >= end || !AS_NEEDED_LEAD_PHRASES.has(canonicalTokenRange(parts, index, reason + 1))) return false;
    reason++;
  }
  if (reason < end) {
    if (PRN_STANDALONE_REASON_LEADS.has(key(parts[reason]))) reason++;
    if (reason >= end || !resolveSymptomDefinition(canonicalTokenRange(parts, reason, end),
        options?.prnReasonMap, options?.symptomMap)) return false;
  }
  if (options?.instructionConceptMap || options?.siteCodeMap) {
    let bare = start;
    while (bare < index && EVENT_ARTICLE_TOKENS.has(key(parts[bare]))) bare++;
    if (declaredNominalRole(parts, start, end, input, options) !== undefined ||
        bare !== start && declaredNominalRole(parts, bare, end, input, options) !== undefined ||
        lookupBodySiteDefinition(options.siteCodeMap, normalizeBodySiteKey(sourceFor(parts, index, end, input)))) return false;
    const reasonRole = declaredNominalRole(parts, index, end, input, options);
    if (reasonRole !== undefined && reasonRole !== AdviceArgumentRole.Condition) return false;
  }
  return true;
}

function actionTailStartsPhrase(parts: Lexeme[], index: number, phrases: ReadonlySet<string>): boolean {
  for (const words of actionTailPhraseTokens(phrases)) {
    if (!words.length || index + words.length > parts.length) continue;
    if (words.every((word, offset) => key(parts[index + offset]) === word)) return true;
  }
  return false;
}

function actionHasLocalRelationBefore(
  parts: Lexeme[], actionStart: number, index: number, options?: ParseOptions
): boolean {
  return relationIndex(parts, actionStart + 1, index, options) >= 0;
}

/** The lexical relation owner excludes relations internal to quantities and
 * nominal daughters. Boundary construction consumes those selected heads. */
function localRelationDaughters(
  parts: Lexeme[], start: number, end: number, options?: ParseOptions
): Array<{ index: number; relation: AdviceRelation }> {
  const daughters: Array<{ index: number; relation: AdviceRelation }> = [];
  for (let cursor = relationIndex(parts, start, end, options); cursor >= 0;
      cursor = relationIndex(parts, cursor + 1, end, options)) {
    const relation = actionArgumentRelation(key(parts[cursor]));
    if (relation) daughters.push({ index: cursor, relation });
  }
  return daughters;
}

function actionHasResolvedSiteBefore(
  parts: Lexeme[],
  actionStart: number,
  index: number,
  options?: ParseOptions,
  directObjectStart?: number
): boolean {
  const firstStart = directObjectStart ?? actionStart + 2;
  for (let start = index - 1; start >= firstStart; start -= 1) {
    const relation = resolveActionRelationSurface(key(parts[start - 1]));
    if (start !== directObjectStart &&
        (!relation || !relationHasSemanticClass(relation, "locative")) &&
        // A registered anatomical governor keeps the same Site boundary even
        // when its advice sense is an interval (for example, BETWEEN).
        !BODY_SITE_LOCATIVE_RELATION_ALIASES.has(key(parts[start - 1])) &&
        !(directObjectStart !== undefined &&
          tokenBelongsToBodySiteRelationPhrase(parts, start - 1, directObjectStart, index))) continue;
    const siteText = parts
      .slice(start, index)
      .map((part) => part.original)
      .join(" ")
      .trim();
    if (!siteText) continue;
    const resolved = resolveBodySitePhraseMeaning(siteText, options?.siteCodeMap, {
      bodySiteContext: options?.context?.bodySiteContext,
      allowTerminalModifierInheritance: true
    });
    if (resolved?.coding || resolved?.definition) {
      if (start === directObjectStart) {
        // Complete registered products own an anatomical modifier: the eye in
        // "eye drops" is not a separate target for a bare temporal activity.
        let nominal = resolveMedicationInstructionConcept(siteText, options);
        const nominalEnd = Math.min(parts.length,
          start + medicationInstructionConceptSpanLimit(key(parts[start]), options));
        let compoundText = siteText;
        for (let end = index; end < nominalEnd && (!nominal || nominal.role === AdviceArgumentRole.Site); end++) {
          compoundText += " " + key(parts[end]);
          nominal = resolveMedicationInstructionConcept(compoundText, options);
        }
        const next = parts[index] && key(parts[index]);
        const extended = next && `${siteText} ${next}`;
        // A registered product-form head can select the resolved anatomy as
        // its modifier (skin cream); locative and measured targets stay separate.
        if (nominal && nominal.role !== AdviceArgumentRole.Site ||
            productRouteHint(siteText) || extended && productRouteHint(extended) ||
            next && productRouteHint(next)) continue;
      }
      return true;
    }
  }
  return false;
}

function actionTailIsRegimenModifier(
  parts: Lexeme[],
  actionStart: number,
  argumentStart: number,
  index: number,
  definition: ActionDefinition | undefined,
  input: string,
  options?: ParseOptions,
  negatedAction = false,
  governedComplement = false,
  regimenTail = false,
  firstAdministrationTime?: AdviceArgument
): boolean {
  const token = key(parts[index]);
  if (!token) return false;
  // A withholding verb selects its own nominal, including a physical meal
  // or an elliptical temporal dose. Its Object/Time valence decides that
  // meaning; a contained event word cannot begin an unrelated regimen.
  if (definition?.argumentParserConfig?.medicationConditionEffect &&
      (MEAL_TIMING_BY_RELATION.get("with")?.has(EVENT_TIMING_TOKENS[token]) ||
       DOSE_TARGET_EVENT_MEMBERS.has(EVENT_TIMING_TOKENS[token]) ||
       DOSE_TARGET_MERIDIEM_CLOCK_RANGES.has(token) ||
       (EVENT_TIMING_TOKENS[token] &&
        isMedicationDoseSlotNominal(parts.slice(argumentStart, index + 1).map(key), options)))) return false;
  // A quantified ocular target belongs to its withholding nominal only
  // beside an already explicit ocular dose and independent cadence. Retain
  // the complete source for the Site grammar; standalone OD stays ambiguous.
  const targetSite = definition?.argumentParserConfig?.medicationConditionEffect
    ? getPrimarySiteMeaningCandidate(parts[index]) : undefined;
  if (targetSite?.route && OCULAR_ROUTE_CODES.has(targetSite.route)) {
    const target = medicationAmountAt({ tokens: parts, options, limit: index }, argumentStart);
    if (target?.unit && target.end === index && !NON_OCULAR_DOSE_UNITS.has(target.unit)) {
      const priorContext = { tokens: parts, options, limit: actionStart };
      for (let start = 0; start < actionStart; start++) {
        const prior = medicationAmountAt(priorContext, start);
        if (!prior?.unit || prior.unit !== target.unit) continue;
        const site = getPrimarySiteMeaningCandidate(parts[prior.end]);
        if (site?.route && OCULAR_ROUTE_CODES.has(site.route) &&
            cadenceNominalEnd(priorContext, prior.end + 1) !== undefined) return false;
      }
    }
  }
  // A procedural action's declared Time daughter has local scope; it cannot
  // become a second global medication administration event.
  if ((definition?.argumentParser === "duration-activity" ||
        definition?.procedural && EVENT_TIMING_TOKENS[token] === EventTiming.Immediate) &&
      resolveMedicationInstructionConcept(token, options)?.role === AdviceArgumentRole.Time) {
    return false;
  }
  if (regimenTail) {
    // The complete registered relation+event starts a new timing daughter;
    // a bare meal noun still belongs to its activity's selected object.
    const mealRelation = MEAL_RELATION_BY_TOKEN.get(token);
    if (mealRelation ? relatedEventTimingExpression(
        parts.slice(index + 1, index + 1 + MAX_EVENT_TIMING_EXPRESSION_PARTS).map(key), mealRelation)
      : (EVENT_ARTICLE_TOKENS.has(token) || EVENT_PREPOSITIONS.has(token)) &&
        eventTimingExpressionAt(parts, index + 1)) return true;
  }
  // A negated procedural directive may take a meal/event lexeme as its
  // OBJECT, not schedule an unrelated medication. "Do not skip meals"
  // therefore keeps the complete source-backed counseling action instead
  // of creating medication timing WITH MEALS.
  if (negatedAction && definition && EVENT_TIMING_TOKENS[token]) {
    // Negation scopes this action even when its positive lexical use is an
    // administration or regimen adjustment. Its object/event cannot become
    // an unrelated positive medication schedule ("never add a bedtime dose").
    return false;
  }
  // Keep the selected immediate Time daughter on an administration head.
  // HPSG decides whether it starts treatment or belongs to using a prepared dose.
  if (EVENT_TIMING_TOKENS[token] === EventTiming.Immediate &&
      (definitionCanRepresentPrimaryAdministration(definition) ||
        definition?.semanticClass === "prepare" && definition.definesDose)) return false;
  // The default valence decides whether this is a complete Time or part of
  // its nominal. Do not split an unmeasured noun at a contained event word.
  if (EVENT_TIMING_TOKENS[token] && definitionCanRepresentPrimaryAdministration(definition) &&
      (!definition?.argumentParser || definition.argumentParser === "default")) return false;
  // A time-like adjective can modify an explicitly typed presentation noun
  // selected by a PROCEDURAL action: "hold only the evening dose" is not a
  // second administration scheduled for the evening. This composes the
  // existing counted-presentation lexicon with the action's object valence;
  // a naked "take at evening" still belongs to the dosage timing grammar.
  const next = parts[index + 1];
  if (definition?.procedural && !definition.primaryAdministrationHead &&
      EVENT_TIMING_TOKENS[token] && next &&
      normalizeUnit(key(next), options)) return false;
  // A lexical avoidance predicate selects its own object and temporal
  // adjuncts; its complement does not schedule the medication administration.
  if (!regimenTail && definition?.semanticClass === "avoidance") return false;
  // A selected subordinate activity or comma-delimited opaque warning has
  // already closed its own valence. Reuse the existing complete duration and
  // maximum constituents for the independently authored regimen tail.
  if (regimenTail && (DURATION_LEAD_TOKENS.has(token) && durationNominalAt(parts, index) ||
      maximumDosePerPeriodAt({ tokens: parts, options }, index))) return true;
  if (PRN_LEADS.has(token) || governedComplement && isExplicitPrnClauseLead(parts, index) ||
      regimenTail && PRN_STANDALONE_REASON_LEADS.has(token) ||
      actionTailStartsPhrase(parts, index, AS_NEEDED_LEAD_PHRASES)) {
    return true;
  }
  // The existing duration daughter supplies its unit; this preparation
  // construction retains local elapsed qualifiers and releases a calendar
  // course bound. A short preparation is not a course merely for using FOR.
  if (!negatedAction && (governedComplement || definition?.semanticClass === "prepare" && definition.definesDose ||
      definitionCanRepresentPrimaryAdministration(definition)) && DURATION_LEAD_TOKENS.has(token)) {
    if (firstAdministrationTime) return false;
    const object = index > argumentStart
      ? resolveMedicationInstructionConcept(sourceFor(parts, argumentStart, index, input).trim(), options) : undefined;
    if (object?.role === AdviceArgumentRole.Object && object.localInstructionObject) return false;
    const duration = durationNominalAt(parts, index)?.synsem.head.schedule;
    if (duration?.durationUnit && duration.durationUnit !== FhirPeriodUnit.Minute &&
        duration.durationUnit !== FhirPeriodUnit.Hour) return true;
  }
  if (!negatedAction && (definition?.semanticClass === "prepare" ||
      definitionCanRepresentPrimaryAdministration(definition))) {
    const offset = eventOffsetQuantityAt({ tokens: parts, options }, index);
    // A preceding registered first-dose anchor already owns this measurement.
    // A later clock/event cannot reuse it as its own offset (anchor-first order).
    if (offset && measuredFirstDoseArgumentFromParts(parts, argumentStart, offset.next, input, 0, options)) return false;
    const relation = offset && resolveActionRelationSurface(key(parts[offset.next]));
    // Keep a complete measured event and its trailing Immediate daughter
    // together under the default valence. A separate interval is still released
    // to the regimen, including after an already selected leading Immediate.
    if (offset && (definition?.semanticClass === "prepare" ||
        (relation === AdviceRelation.Before || relation === AdviceRelation.After)) &&
        relationHasGrammarFeature(relation, "timeComplement")) {
      const eventEnd = measuredActionEventEnd(parts, offset.next + 1, relation);
      if (eventEnd !== undefined) {
        const leadingTime = argumentFromParts(parts, argumentStart, index, input, undefined, options);
        return definition?.semanticClass === "prepare" ||
          Boolean(definition?.argumentParser && definition.argumentParser !== "default") ||
          EVENT_TIMING_TOKENS[key(parts[eventEnd])] !== EventTiming.Immediate &&
            !(leadingTime?.role === AdviceArgumentRole.Time && leadingTime.conceptId === "immediacy");
      }
      // Keep a representable bounded Duration with its selected Activity.
      // Unresolved event ranges still belong to the shared offset constituent;
      // an explicit elapsed-duration governor always retains its qualification.
      const currentGovernor = actionArgumentRelation(token);
      const previousGovernor = actionArgumentRelation(key(parts[index - 1]));
      const durationGoverned = relationHasGrammarFeature(currentGovernor, "durationLead") ||
        relationHasGrammarFeature(previousGovernor, "durationLead") ||
        offset.minutes !== undefined && (relationHasGrammarFeature(currentGovernor, "includeDuration") ||
          relationHasGrammarFeature(previousGovernor, "includeDuration"));
      const activity = !durationGoverned && semanticActivityWindowAt({ tokens: parts, options }, offset.next, true);
      if (activity) return definition?.semanticClass === "prepare" ||
        Boolean(definition?.argumentParser && definition.argumentParser !== "default") ||
        EVENT_TIMING_TOKENS[key(parts[offset.next + activity.tokens.length])] !== EventTiming.Immediate;
    }
  }
  const previous = parts[index - 1];
  const previousValue = previous
    ? previous.kind === "NUMBER" || previous.kind === "NUMBER_RANGE" ||
      INSTRUCTION_NUMBER_WORDS.has(key(previous))
    : false;
  const localAmountUnit = definition?.acceptsAmount && previousValue
    ? instructionQuantityUnitAt(parts, index, parts.length, options)
    : undefined;
  // A complete route governor ends an affirmative administration before its
  // route phrase. A prohibition retains that same source inside its own action.
  if (!negatedAction && hasGovernedRouteAt(parts, index, options)) return true;
  // A counted presentation keeps its unit even when that word also names a route.
  if (!negatedAction && !localAmountUnit && !actionArgumentRelation(token) &&
      (options?.routeMap?.[token] || hasRouteMeaning({ lower: token }))) {
    const previousRelation = actionArgumentRelation(key(parts[index - 1]));
    const nominal = resolveMedicationInstructionConcept(token, options) ?? (next
      ? resolveMedicationInstructionConcept(token + " " + key(next), options) : undefined) ??
      (definition?.argumentParser === "site" ? codingFromSite(parts[index].original, options) : undefined);
    // A route word inside an independently licensed material/nominal daughter
    // does not end that daughter (a patch, an oral syringe, or a selected site).
    if (!nominal && !bodySiteModifierHasLocativeGovernor(parts, index) &&
        !relationHasSemanticClass(previousRelation, "locative") &&
        !relationHasSemanticClass(previousRelation, "accompaniment") &&
        !relationHasGrammarFeature(previousRelation, "accompanimentComplement")) return true;
  }
  // A complete selected Time can end before an independent maximum daughter,
  // including without a separator. The declared nominal owner supplies proof;
  // an unknown object or a procedural count cannot supply that Time.
  if (!negatedAction && definitionCanRepresentPrimaryAdministration(definition) &&
      MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(token) &&
      maximumConstituentAt({ tokens: parts, options }, index) &&
      argumentFromParts(parts, argumentStart, index, input, undefined, options)?.role === AdviceArgumentRole.Time) return true;
  // The complete typed maximum is a regimen adjunct after the preparation.
  // A comparator without a period still belongs to its own amount/material.
  if (!negatedAction && (governedComplement || definition?.definesDose && previous &&
      /^[,;:]$/u.test(previous.original.trim())) &&
      maximumDosePerPeriodAt({ tokens: parts, options }, index)) return true;
  const lexicalTiming = !localAmountUnit && Boolean(
    timingAbbreviationAt(parts[index], token) || compactFrequencyParts(token) ||
    WORD_FREQUENCIES[token] ||
    EVENT_TIMING_TOKENS[token] ||
    EVERY_INTERVAL_TOKENS.has(token) ||
    FREQUENCY_SIMPLE_WORDS[token] !== undefined
  );
  const countCadence = !lexicalTiming && !localAmountUnit && !negatedAction
    ? countFrequencyNominalAt({ tokens: parts, options }, index) : undefined;
  const completeCadence = countCadence?.schedule.frequency !== undefined &&
    !clinicalDurationAt({ tokens: parts, options }, index);
  const timing = lexicalTiming || completeCadence;
  // A meridiem already selected by the clock reader belongs to that clock;
  // it cannot become a fresh event/cadence boundary inside a preparation.
  if (timing && previousValue && parseClockToken(previous, parts[index])?.tokens.length === 2) return false;
  let temporalEnd = completeCadence ? countCadence!.end : index + 1;
  if (!timing) {
    if (!previous || !/^[,;:]$/u.test(previous.original.trim())) return false;
    const relation = resolveActionRelationSurface(token);
    if (!relation) return false;
    const eventTail = parts.slice(index + 1, Math.min(parts.length, index + 4));
    if (!eventTail.some((part) => Boolean(EVENT_TIMING_TOKENS[key(part)]))) return false;
    const event = eventTimingExpressionAt(parts, index + 1);
    if (event) temporalEnd = index + 1 + event.length;
  }
  if (definition?.argumentParser === "object-time") return false;
  const relations = localRelationDaughters(parts, actionStart + 1, index, options);
  if (!relations.length) return true;
  // A completed typed WITH-material constituent cannot consume a following
  // regimen cadence. This is the same argument unifier used to build the
  // action; a mere preceding preposition without a typed complement does
  // not license this boundary.
  for (let selected = relations.length - 1; selected >= 0; selected--) {
    const { index: cursor, relation } = relations[selected];
    // A selected Time nominal owns its complete registered phrase, including
    // a head such as "each" that can independently start a regimen cadence.
    // Check the nearest relation before releasing an earlier material daughter.
    if (relationHasGrammarFeature(relation, "timeComplement")) {
      const start = cursor + 1;
      const limit = Math.min(parts.length,
        start + medicationInstructionConceptSpanLimit(key(parts[start]), options));
      for (let end = index + 1; end <= limit; end++) {
        const nominal = resolveMedicationInstructionConcept(parts.slice(start, end).map(key).join(" "), options);
        if (nominal?.role === AdviceArgumentRole.Time) return false;
      }
      // A complete coordinated daughter stays under its governing relation;
      // its event token cannot also start an independent regimen here.
      if (timeArgumentsFromParts(parts, start, temporalEnd, input, 0, relation,
          temporalEnd, options, false, true)?.length) return false;
    }
    if (cursor + 1 >= index) continue;
    // A complete clock daughter also ends before a separate regimen cadence.
    // Reuse the shared clock reader within this existing local-valence walk.
    if (!negatedAction && relationHasGrammarFeature(relation, "timeComplement") &&
        index - cursor <= 3) {
      const clock = parseClockToken(parts[cursor + 1], cursor + 2 < index ? parts[cursor + 2] : undefined);
      if (clock && clock.tokens.length === index - cursor - 1) return true;
    }
    if (!negatedAction && relationHasGrammarFeature(relation, "timeComplement")) {
      const times = timeArgumentsFromParts(parts, cursor + 1, index, input, 0, relation, index, options, false, true);
      if (times?.length && times.every(argument => argument.role === AdviceArgumentRole.Time ||
          argument.role === AdviceArgumentRole.MealState || argument.role === AdviceArgumentRole.Activity &&
            Boolean(argument.conceptId || argument.coding?.code))) return true;
    }
    // These valences already select a complete medium/destination nominal,
    // including source-backed names and qualitative amounts. Its following
    // recognized cadence is not part of that nominal merely for lacking a code.
    if (!negatedAction &&
        (governedComplement || definition?.argumentParser === "mix-substance" ||
          definition?.argumentParser === "amount-material-destination") &&
        (relationHasSemanticClass(relation, "locative") ||
          relationHasGrammarFeature(relation, "accompanimentComplement"))) return true;
    if (relationHasSemanticClass(relation, "accompaniment")) {
      const times = timeArgumentsFromParts(parts, cursor + 1, index, input, 0, relation, index, options, false, true);
      if (times?.length && times.every(argument => argument.role === AdviceArgumentRole.Time ||
          argument.role === AdviceArgumentRole.MealState)) return true;
    }
    if (!relationHasGrammarFeature(relation, "accompanimentComplement")) continue;
    const complement = nominalAccompanimentArgument(parts, cursor + 1, index, input, 0, relation, options)
      ?? argumentFromParts(parts, cursor + 1, index, input, undefined, options);
    if (complement?.role === AdviceArgumentRole.Substance) {
      if (complement.conceptId || complement.quantity) return true;
      if (!negatedAction) {
        // The ingest valence already recognizes qualified fluid nominals while
        // retaining their source and unmeasured container. The same complete
        // companion ends before an independently authored cadence here.
        const start = cursor + 1;
        const coordinated = argumentCoordinationMembers(parts, start, index).length > 1;
        const nominal = classifyArgument(canonicalTokenRange(parts, start, index), coordinated);
        if (nominal.role === AdviceArgumentRole.Substance && nominal.conceptId) {
          // A complete registered nominal owns a contained timing word before
          // a qualified prefix can license this boundary.
          const limit = Math.min(parts.length,
            start + medicationInstructionConceptSpanLimit(key(parts[start]), options));
          for (let end = index + 1; end <= limit; end++) {
            if (resolveMedicationInstructionConcept(sourceFor(parts, start, end, input), options) ||
                resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, end), options)) return false;
          }
          return true;
        }
      }
    }
  }
  // A recognized material/object complement is complete before the next
  // cadence, after its independently governed Time daughter was considered.
  if (definition?.argumentParser === "object-amount-material") return true;
  return actionHasResolvedSiteBefore(parts, actionStart, index, options);
}

function relatedEventAfter(
  parts: Lexeme[], index: number, relation: "before" | "after" | "with"
) {
  return relatedEventTimingExpression(
    parts.slice(index + 1, index + 1 + MAX_EVENT_TIMING_EXPRESSION_PARTS).map(key), relation);
}

function shortProcedureDurationAt(
  parts: Lexeme[], start: number, input: string, offset: number
): { duration: AdviceArgument; end: number; courseAdmissibleMixedUnits?: true } | undefined {
  const selected: { courseAdmissibleMixedUnits?: true } = {};
  const duration = durationArgumentAt(parts, start, parts.length, input, offset, selected);
  if (!duration?.span) return undefined;
  const end = partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset, start);
  return end === undefined ? undefined : { ...selected, duration, end };
}

function elapsedArgumentEndsAt(parts: Lexeme[], index: number, options?: ParseOptions): boolean {
  const next = parts[index];
  if (!next || /^[,;.!?]$/u.test(next.original)) return true;
  const surface = key(next);
  return ACTION_SEQUENCE_MARKERS.has(surface) ||
    isExplicitPrnClauseLead(parts, index) ||
    relationHasGrammarFeature(actionArgumentRelation(surface), "conditionalTail") ||
    ACTION_COORDINATION_CONNECTORS.has(surface) &&
      Boolean(ACTION_SEQUENCE_MARKERS.has(key(parts[index + 1])) || actionMatchAt(parts, index + 1, options));
}

/** A bounded clock keeps its relative governor as an adjunct of an elapsed action. */
function elapsedClockAt(
  parts: Lexeme[], relationIndex: number, relation: AdviceRelation | undefined, input: string, offset: number,
  options?: ParseOptions
): { temporalAdjunct: AdviceArgument; end: number } | undefined {
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return undefined;
  const start = relationIndex + 1;
  const clock = parseClockAt(parts, start);
  if (!clock) return undefined;
  const end = start + clock.tokens.length;
  if (!elapsedArgumentEndsAt(parts, end, options)) return undefined;
  const bounds = semanticArgumentBounds(parts, start, end);
  return {
    end,
    temporalAdjunct: {
      ...clockTimeArgument(parts, start, end, input, clock.value), relation,
      span: rangeFor(parts, bounds.start, bounds.endExclusive, offset)
    }
  };
}

/** A calendar or Event nominal can govern a following independent Clock.
 * Share the actual registered boundary with the selected Clock construction. */
export function referenceClockNominal(
  parts: Lexeme[], governor: number, end: number, options?: ParseOptions
) {
  if (governor + 3 >= end) return undefined;
  const relation = resolveActionRelationSurface(key(parts[governor]));
  if (!relation || !relationHasGrammarFeature(relation, "timeComplement")) return undefined;
  const first = governor + 1;
  const calendar = relation === AdviceRelation.On ? weekdayNominalAt({ tokens: parts, options, limit: end }, first) : undefined;
  const event = calendar ? undefined : eventTimingExpressionAt(parts, first);
  const boundary = calendar?.end ?? (event && first + event.length);
  if (!boundary || calendar?.alternative || boundary >= end ||
      !CLOCK_LEAD_TOKENS.has(key(parts[boundary]))) return undefined;
  return { relation, first, calendar, event, boundary };
}

function referenceClocksAt(
  parts: Lexeme[], start: number, input: string, offset: number, options?: ParseOptions,
  governedTimeEnd?: number
): { args: AdviceArgument[]; end: number; extent: number; alternative: boolean; relativeStart?: number } | undefined {
  let args: AdviceArgument[] | undefined;
  let next = start, end = start, extent = start;
  let relation: AdviceRelation | undefined;
  let alternative = false;
  const firstClockStart = CLOCK_LEAD_TOKENS.has(key(parts[start])) ? start + 1 : start;
  while (next < parts.length) {
    const lead = key(parts[next]);
    const hasLead = CLOCK_LEAD_TOKENS.has(lead);
    const clockStart = hasLead ? next + 1 : next;
    const clock = parseClockAt(parts, clockStart) ??
      (governedTimeEnd !== undefined && !options?.eventClock?.[EventTiming.Noon]
        ? relativeNoonAt(parts, clockStart, governedTimeEnd) : undefined);
    if (!clock) break;
    if (args?.length && coordinationConnectorKind(key(parts[next - 1])) === "disjunction") alternative = true;
    if (hasLead) relation = actionArgumentRelation(lead);
    end = clockStart + clock.tokens.length;
    // The lexer can consume suffix punctuation outside the semantic extent.
    const bounds = semanticArgumentBounds(parts, clockStart, end);
    extent = bounds.endExclusive;
    (args ??= []).push({
      ...clockTimeArgument(parts, clockStart, end, input, clock.value),
      relation, span: rangeFor(parts, bounds.start, extent, offset)
    });
    // A connector belongs to the list only after the next complete clock
    // has been read. A following action remains available to coordination.
    if (!isClockListSeparator(key(parts[end])) &&
        coordinationConnectorKind(key(parts[end])) !== "disjunction") break;
    next = end + 1;
    if (parts[end]?.original === "," && coordinationConnectorKind(key(parts[next])) !== "unknown") next++;
  }
  if (args && (alternative || args.length > 1 && extent === governedTimeEnd)) {
    // Preserve the original connector for a governed Time or an alternative.
    // Other referenced Activities keep their individual conjunctive clocks.
    const complete = argumentFromParts(parts, firstClockStart, extent, input, AdviceArgumentRole.Time, options);
    if (!complete) return undefined;
    args = [{ ...complete, role: AdviceArgumentRole.Time, relation: args[0].relation,
      span: rangeFor(parts, firstClockStart, extent, offset) }];
  }
  // The list reached another relative governor instead of a bare
  // Clock. Preserve its argument slot for the existing suffix reader.
  let relativeStart: number | undefined;
  if (args && governedTimeEnd !== undefined && next > end && next < governedTimeEnd) {
    const offsetMeasure = durationArgumentAt(parts, next, governedTimeEnd, input, offset);
    const governor = offsetMeasure?.span && !offsetMeasure.relation
      ? partIndexAfterAbsoluteSourceEnd(parts, offsetMeasure.span.end, offset) : next;
    if (governor !== undefined && governor < governedTimeEnd &&
        resolveActionRelationSurfaceByGrammarFeature(key(parts[governor]), "activityFallback"))
      relativeStart = governor + 1;
  }
  return args && { args, end, extent, alternative, relativeStart };
}

/** A quantified action can supply the temporal event for a measured
 * procedure. Its complete timing, if present, stays with that reference. */
function measuredTemporalReferenceAt(
  parts: Lexeme[], index: number, relation: AdviceRelation | undefined, input: string, offset: number, options?: ParseOptions
): MeasuredTemporalReference | undefined {
  if (relation !== AdviceRelation.After && relation !== AdviceRelation.Before) return undefined;
  const start = index + 1;
  const action = actionMatchAt(parts, start, options);
  if (!action?.definition.acceptsAmount || !definitionCanRepresentPrimaryAdministration(action.definition)) return undefined;
  const doseEnd = explicitDoseLexicalEnd(parts, start + action.length, options);
  if (doseEnd === undefined) return undefined;
  const tail = parts[doseEnd];
  if (!tail || /^[;.!?]$/u.test(tail.original)) return rangeFor(parts, start, doseEnd, offset);
  // An inflected or dual-use activity head licenses a reference with its own
  // timing or a following independent action.
  if (!actionActivityForm(parts, start, start + action.length, action.definition, options)) return undefined;
  const context = { tokens: parts, options };
  const leadingCadenceEnd = cadenceNominalEnd(context, doseEnd);
  const clocks = referenceClocksAt(parts, leadingCadenceEnd ?? doseEnd, input, offset, options);
  const trailingCadenceEnd = clocks && leadingCadenceEnd === undefined ? cadenceNominalEnd(context, clocks.end) : undefined;
  let end = trailingCadenceEnd ?? clocks?.end ?? leadingCadenceEnd;
  if (end === undefined) {
    const timeStart = EVENT_PREPOSITIONS.has(key(tail)) ? doseEnd + 1 : doseEnd;
    const event = eventTimingExpressionAt(parts, timeStart);
    if (event) end = timeStart + event.length;
  }
  const referenceEnd = end ?? doseEnd;
  const extent = clocks && trailingCadenceEnd === undefined ? clocks.extent : referenceEnd;
  const reference: MeasuredTemporalReference = rangeFor(parts, start, extent, offset);
  if (end !== undefined) reference.timing = rangeFor(parts, doseEnd, extent, offset);
  if (parts[referenceEnd] && !/^[;.!?]$/u.test(parts[referenceEnd].original)) {
    let sequence = referenceEnd;
    if (parts[sequence]?.original === ",") sequence++;
    // A conditional or PRN daughter has its own scope after the complete
    // reference. The clause decides whether it governs the dose or advice.
    if (!isExplicitPrnClauseLead(parts, sequence) &&
        !relationHasGrammarFeature(actionArgumentRelation(key(parts[sequence])), "conditionalTail")) {
      if (coordinationConnectorKind(key(parts[sequence])) === "conjunction") sequence++;
      if (!ACTION_SEQUENCE_MARKERS.has(key(parts[sequence]))) return undefined;
      const sequelStart = sequence + 1;
      const bareSequel = actionMatchAt(parts, sequelStart, options);
      const prefixedSequel = bareSequel ? undefined : prefixedActionAt(parts, sequelStart, options);
      const sequel = bareSequel ?? prefixedSequel?.match;
      const sequelHead = prefixedSequel?.actionIndex ?? sequelStart;
      if (!sequel || actionActivityForm(parts, sequelHead, sequelHead + sequel.length,
          sequel.definition, options) === "nonfinite") return undefined;
      // A sequenced directive closes the embedded activity. Its connector
      // joins the enclosing procedure to the next action in this clause.
      reference.continuation = {
        span: { start: reference.end, end: offset + parts[sequelStart].sourceStart },
        lemma: sequel.definition.code
      };
    }
  }
  if (clocks) {
    const { args } = clocks;
    const cadenceEnd = leadingCadenceEnd ?? trailingCadenceEnd;
    if (cadenceEnd !== undefined) {
      const cadenceStart = leadingCadenceEnd !== undefined ? doseEnd : clocks.end;
      const cadence: AdviceArgument = {
        role: AdviceArgumentRole.Time,
        text: sourceFor(parts, cadenceStart, cadenceEnd, input),
        span: rangeFor(parts, cadenceStart, cadenceEnd, offset)
      };
      if (leadingCadenceEnd !== undefined) args.unshift(cadence);
      else args.push(cadence);
    }
    reference.clockTiming = {
      arguments: args, startIndex: doseEnd, endIndex: referenceEnd, sourceEnd: offset + parts[referenceEnd - 1].sourceEnd
    };
  }
  return reference;
}

function elapsedAfterCadence(
  parts: Lexeme[], actionStart: number, argumentStart: number, index: number, input: string, offset: number,
  options?: ParseOptions
): (SelectedElapsedArguments & { cadence: InterleavedCadence; end: number }) | undefined {
  const cadenceEnd = cadenceNominalEnd({ tokens: parts, options }, index);
  if (cadenceEnd === undefined || !DURATION_LEAD_TOKENS.has(key(parts[cadenceEnd])) ||
      actionHasLocalRelationBefore(parts, actionStart, index, options)) return undefined;
  const match = shortProcedureDurationAt(parts, cadenceEnd, input, offset);
  if (!match) return undefined;
  // A following relation can complete a different temporal nominal, such
  // as a treatment-origin bound. The elapsed phrase needs its own boundary.
  const surface = key(parts[match.end]);
  const mealRelation = MEAL_RELATION_BY_TOKEN.get(surface);
  const meal = mealRelation && relatedEventAfter(parts, match.end, mealRelation);
  if (meal) {
    const mealEnd = match.end + 1 + meal.length;
    return { ...match, cadence: { ...rangeFor(parts, index, cadenceEnd, offset),
      meal: rangeFor(parts, match.end, mealEnd, offset) }, end: mealEnd };
  }
  if (elapsedArgumentEndsAt(parts, match.end, options)) {
    return { ...match, cadence: rangeFor(parts, index, cadenceEnd, offset) };
  }
  const relation = actionArgumentRelation(surface);
  const clock = elapsedClockAt(parts, match.end, relation, input, offset, options);
  if (clock) return { duration: match.duration, ...clock, cadence: rangeFor(parts, index, cadenceEnd, offset) };
  if (relationHasGrammarFeature(relation, "activityFallback")) {
    const measuredReference = measuredTemporalReferenceAt(parts, match.end, relation, input, offset, options);
    if (measuredReference) {
      return { ...match, cadence: { ...rangeFor(parts, index, cadenceEnd, offset), measuredReference } };
    }
    const start = match.end + 1;
    const limit = Math.min(parts.length, start + medicationInstructionConceptSpanLimit(key(parts[start]), options));
    // Select one complete Activity. A recognized prefix cannot absorb a
    // following quantified administration or other unowned source.
    for (let end = limit; end > start; end -= 1) {
      if (!elapsedArgumentEndsAt(parts, end, options)) continue;
      const activity = knownTemporalActivity(parts, start, end, input, options);
      if (activity) return {
        duration: match.duration, cadence: rangeFor(parts, index, cadenceEnd, offset), end,
        temporalAdjunct: { ...activity, relation, span: rangeFor(parts, start, end, offset) }
      };
    }
  }
  // A measured head with independently licensed cadence and Duration is
  // complete even if its next adjunct is unresolved. Leave that source to
  // its usual consumers. A course window with a specified origin can still
  // claim the temporal quantity.
  const unit = match.duration.quantity?.unit;
  if ((match.courseAdmissibleMixedUnits || unit && COURSE_DURATION_UNITS.has(unit)) &&
      immediateTreatmentOriginAt({ tokens: parts }, match.end)) return undefined;
  const amountEnd = explicitDoseLexicalEnd(parts, argumentStart, options, index);
  if (amountEnd === undefined || amountEnd !== index && !(amountEnd === index - 1 &&
      parts[amountEnd]?.original === "." && dottedDoseUnitAt(parts, amountEnd - 1))) return undefined;
  return { ...match, cadence: rangeFor(parts, index, cadenceEnd, offset) };
}

/**
 * A comma can separate coordinated imperatives, but cannot by itself extend
 * a preceding prohibition. A final and/or closes an already selected bare
 * action; otherwise its following daughter must be a licensed action to
 * distinguish the list from object coordination. Strong boundaries start
 * an independent scope.
 */
type ActionListCoordinationResult = "conjunction" | "disjunction" | "unknown" | { opaqueTailStart: number };

function actionListCoordination(
  parts: Lexeme[],
  bridgeStart: number,
  actionStart: number,
  actionHeadEnd: number,
  options?: ParseOptions
): ActionListCoordinationResult {
  const bridge = parts.slice(bridgeStart, actionStart).map(key);
  if (bridge.some((token) =>
    token !== "," && !ACTION_COORDINATION_CONNECTORS.has(token)
  )) return "unknown";
  const explicit = bridge.filter((token) => ACTION_COORDINATION_CONNECTORS.has(token));
  if (explicit.length) return coordinationConnectorKind(explicit[explicit.length - 1]);
  // English and Thai permit bare adjacent imperative daughters in a
  // coordinated list whose final daughter carries the explicit "and/or".
  // Without such a final coordination license, juxtaposition alone is NOT
  // sufficient to inherit the previous prohibition.
  if (bridge.length && bridge.indexOf(",") < 0) return "unknown";

  // Bounded lookahead inside the existing local list. Registered action
  // daughters and a direct object's final clause comma retain the known
  // prohibition before an opaque tail. Argument relations and internal
  // nominal commas keep their conjunction at the object owner.
  const end = Math.min(parts.length, actionStart + 24);
  let bareHead = true, directObject = true, afterComma = false;
  for (let cursor = actionHeadEnd; cursor < end; cursor += 1) {
    const token = key(parts[cursor]);
    if (/^[;.!?:]$/u.test(token) || ACTION_SEQUENCE_MARKERS.has(token) ||
        relationHasGrammarFeature(resolveActionRelationSurface(token), "conditionalTail")) break;
    if (token === ",") { afterComma = true; continue; }
    if (!ACTION_COORDINATION_CONNECTORS.has(token)) {
      if (prefixedActionAt(parts, cursor, options)) break;
      const head = bareHead || afterComma ? actionMatchAt(parts, cursor, options) : undefined;
      if (head) {
        // A further registered action is another daughter of this same list,
        // not an object word that removes the previous daughter's license.
        cursor += head.length - 1;
        bareHead = directObject = true;
      } else {
        // An accompaniment or an internal nominal comma owns its following
        // conjunction. A single direct object may instead close before , AND/OR.
        if (afterComma || actionArgumentRelation(token)) directObject = false;
        bareHead = false;
      }
      afterComma = false;
      continue;
    }
    let daughter = cursor + 1;
    while (daughter < end && key(parts[daughter]) === ",") daughter += 1;
    if (daughter >= end || /^[;.!?:]$/u.test(key(parts[daughter])) ||
        ACTION_SEQUENCE_MARKERS.has(key(parts[daughter])) ||
        prefixedActionAt(parts, daughter, options)?.explicitDirective === true) continue;
    if (bareHead || directObject && afterComma || actionMatchAt(parts, daughter, options)) {
      return coordinationConnectorKind(token);
    }
    // No clause comma or known action proves this last daughter. Let its
    // selected nominal decide whether the whole warning must remain opaque.
    if (directObject && !afterComma) return { opaqueTailStart: parts[daughter].sourceStart };
    directObject = afterComma = false;
  }
  return "unknown";
}

/**
 * A coordinated prohibition cannot inherit across a completed directive.
 * The source tokens already carry punctuation/sequence boundaries, so keep
 * the local typed construction's scope instead of looking ahead beyond its
 * clause and merging unrelated positive actions.
 */
function withinActionDirectiveScope(
  parts: readonly Lexeme[],
  previousEnd: number,
  currentStart: number,
  baseOffset: number
): boolean {
  for (const part of parts) {
    const start = baseOffset + part.sourceStart;
    const end = baseOffset + part.sourceEnd;
    if (start < previousEnd || end > currentStart) continue;
    const surface = part.original.trim();
    if (/^[;.!?:]$/u.test(surface) || ACTION_SEQUENCE_MARKERS.has(key(part)) ||
        relationHasGrammarFeature(resolveActionRelationSurface(key(part)), "conditionalTail")) return false;
  }
  return true;
}

/** A selected local complement distinguishes an independent command from a
 * bare/shared medication daughter; coordination consumes it after parsing. */
function actionHasIndependentComplement(frame: AdviceFrame, definition?: ActionDefinition): boolean {
  return Boolean(definition?.argumentParserConfig?.implicitComplement || frame.args.some(argument =>
    (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Substance ||
     argument.role === AdviceArgumentRole.Site || argument.role === AdviceArgumentRole.Theme ||
     argument.role === AdviceArgumentRole.Container) &&
    argument.conceptId !== "product" && argument.conceptId !== "medication-dose" &&
    argument.conceptId !== "medication-administration"));
}

/** Extend only this parse's output-owned unresolved constituent. */
function extendOpaqueDirective(
  span: CanonicalSourceSpan, parts: Lexeme[], end: number, input: string, offset: number
): void {
  if (!end) return;
  const range = trimActionRange(input, { start: span.start, end: offset + parts[end - 1].sourceEnd }, offset);
  if (range.end <= span.end) return;
  span.end = range.end;
  span.text = input.slice(span.start - offset, span.end - offset);
}

/** Internal selected action/source result; public action parsing still returns frames. */
export interface InstructionActionProgram {
  frames: AdviceFrame[];
  opaqueSpans?: CanonicalSourceSpan[];
  interleavedCadences?: Map<AdviceFrame, InterleavedCadence>;
  governedElapsedNominals?: Map<AdviceFrame, AdviceArgument>;
  /** Short Result reading to its co-generated whole Action in frames. */
  widerResults?: Map<AdviceFrame, number>;
  /** Competing original product-purpose reading of this measured lexical head. */
  measuredPurposeReadings?: Map<AdviceFrame, number>;
}

function isUnregisteredGovernedActivity(
  parts: Lexeme[], index: number, options: ParseOptions | undefined, input: string
): boolean {
  return parts[index]?.kind === "WORD" &&
    !ACTION_COORDINATION_CONNECTORS.has(key(parts[index])) && !actionArgumentRelation(key(parts[index])) &&
    relationHasGrammarFeature(resolveActionRelationSurface(key(parts[index - 1])), "activityFallback") &&
    !eventTimingExpressionAt(parts, index) && !clinicalDurationAt({ tokens: parts, options }, index, true) &&
    qualifiedMealStateNominalEnd(parts, index, options, input) === undefined &&
    explicitDoseLexicalEnd(parts, index, options) === undefined;
}

export function actionActivityForm(
  parts: Lexeme[], start: number, end: number, definition: ActionDefinition | undefined,
  options: ParseOptions | undefined
): "nonfinite" | "dual-use" | undefined {
  let form: "dual-use" | undefined;
  for (const candidate of actionPhraseCandidates(parts, start, end - start)) {
    const surface = normalizeActionSurface(candidate);
    const alias = (definition?.activityAliases?.indexOf(surface) ?? -1) >= 0;
    const nominal = alias ? undefined : resolveMedicationInstructionConcept(surface, options);
    if (alias || nominal?.role === AdviceArgumentRole.Activity &&
        (nominal.verbalAliases?.indexOf(surface) ?? -1) < 0) {
      if ((definition?.dualUseActivityAliases?.indexOf(surface) ?? -1) < 0) return "nonfinite";
      form = "dual-use";
    }
  }
  return form;
}

/** A bare activity selected by a registered WITHOUT governor closes before
 * an independently declared regimen nominal. Finite heads and actual local
 * arguments do not inherit this lexical boundary. */
function withoutActivityRegimenTail(
  parts: Lexeme[], start: number, actionStart: number, argumentStart: number,
  index: number, definition: ActionDefinition, options?: ParseOptions
): boolean {
  if (index !== argumentStart ||
      !actionActivityForm(parts, actionStart, argumentStart, definition, options)) return false;
  let governed = false;
  for (let cursor = start - 1; cursor >= 0; cursor--) {
    const token = key(parts[cursor]), relation = actionArgumentRelation(token);
    if (relation === AdviceRelation.Without) { governed = true; break; }
    if (relation || ACTION_SEQUENCE_MARKERS.has(token) || /^[;.!?:]$/u.test(token) ||
        parts[cursor].kind === "NUMBER" || parts[cursor].kind === "NUMBER_RANGE") return false;
    const prefix = prefixedActionAt(parts, cursor, options);
    const head = prefix?.match ?? actionMatchAt(parts, cursor, options);
    const headStart = prefix?.actionIndex ?? cursor;
    if (head && !actionActivityForm(parts, headStart, headStart + head.length, head.definition, options))
      return false;
  }
  if (!governed) return false;
  const token = key(parts[index]), duration = DURATION_LEAD_TOKENS.has(token)
    ? durationNominalAt(parts, index)?.synsem.head.schedule : undefined;
  if (duration?.durationUnit && duration.durationUnit !== FhirPeriodUnit.Second &&
      duration.durationUnit !== FhirPeriodUnit.Minute && duration.durationUnit !== FhirPeriodUnit.Hour)
    return true;
  const mealRelation = MEAL_RELATION_BY_TOKEN.get(token);
  if (mealRelation && relatedEventTimingExpression(
      parts.slice(index + 1, index + 1 + MAX_EVENT_TIMING_EXPRESSION_PARTS).map(key), mealRelation))
    return true;
  if ((EVENT_ARTICLE_TOKENS.has(token) || EVENT_PREPOSITIONS.has(token)) &&
      eventTimingExpressionAt(parts, index + 1)) return true;
  const event = eventTimingExpressionAt(parts, index);
  return Boolean(event && resolveMedicationInstructionConcept(
    canonicalTokenRange(parts, index, index + event.length), options)?.role === AdviceArgumentRole.Time);
}

function nominalGovernor(relation: AdviceRelation): boolean {
  return relationHasSemanticClass(relation, "locative") || relationHasSemanticClass(relation, "accompaniment") ||
    relationHasGrammarFeature(relation, "accompanimentComplement");
}

/** A selected governed nominal can contain an action-shaped modifier. Its
 * actual argument/source identity licenses the extent without retiring the
 * independent action candidate or inventing a material concept. */
function governedNominalOwnsHead(
  frame: AdviceFrame, definition: ActionDefinition, parts: Lexeme[],
  headStart: number, headEnd: number, input: string, options: ParseOptions | undefined,
  explicitDirective: boolean
): boolean {
  for (const nominal of frame.args) {
    const span = nominal.span;
    if (!span || parts[headStart].sourceStart < span.start ||
        parts[headEnd - 1].sourceEnd > span.end) continue;
    const start = partIndexForAbsoluteSourceStart(parts, span.start, 0);
    const end = partIndexAfterAbsoluteSourceEnd(parts, span.end, 0);
    if (start === undefined || end === undefined || start === 0) continue;
    const relation = actionArgumentRelation(key(parts[start - 1]));
    if (!relation || nominal.relation !== relation || !nominalGovernor(relation)) continue;
    // The actual measured accompaniment owns its complete nominal tail.
    // Its bare internal head remains an independent lexical candidate, but
    // does not truncate this selected Material/Substance valence.
    if (nominal.quantity && !explicitDirective && headEnd < end &&
        !actionAtDirectiveBoundary(parts, headStart) &&
        relationHasSemanticClass(relation, "accompaniment") &&
        (nominal.role === AdviceArgumentRole.Substance ||
         nominal.role === AdviceArgumentRole.Material)) {
      // The measurement must belong to the preceding nominal prefix, not
      // to a following independent administration contained by this probe.
      const quantity = parseQuantityArgument(parts, start, headStart, input, 0, options);
      if (quantity?.quantity && quantity.span) return true;
    }
    if (!definition.argumentParser || definition.argumentParser === "default") {
      // A direct Object followed by its accompaniment keeps the complete
      // governed nominal. The bare internal head must have a nominal tail;
      // an explicit directive or coordinator still starts its own command.
      if (explicitDirective || actionAtDirectiveBoundary(parts, headStart) || headEnd >= end ||
          !relationHasSemanticClass(relation, "accompaniment") &&
          !relationHasGrammarFeature(relation, "accompanimentComplement")) continue;
      for (const primary of frame.args) {
        if (!primary.relation && primary.span &&
            (primary.role === AdviceArgumentRole.Object || primary.role === AdviceArgumentRole.Theme) &&
            primary.span.end <= parts[start - 1].sourceStart) return true;
      }
      continue;
    }
    // Complete configured nominals own their whole typed role, including
    // an instrument or Object that must not be recoded as a liquid.
    const measuredGroup = selectedMeasuredMaterialGroup(nominal);
    if (!explicitDirective && measuredGroup?.some(member =>
        member.start < parts[headStart].sourceStart && parts[headEnd - 1].sourceEnd <= member.end)) return true;
    const whole = internalArgument(canonicalTokenRange(parts, start, end),
      sourceFor(parts, start, end, input), options);
    if (whole && whole.role === nominal.role && whole.conceptId === nominal.conceptId) return true;
    if (explicitDirective || nominal.role !== AdviceArgumentRole.Substance &&
        nominal.role !== AdviceArgumentRole.Material) continue;
    // Reuse the MIX constructor's declared primary head. The preceding
    // qualifier stays authored; no adjective or command meaning is invented.
    const primary = configuredConceptIndex(parts, start, end,
      definition.argumentParserConfig?.primaryConcepts);
    if (primary !== end - 1 || primary < headEnd) continue;
    const head = internalArgument(key(parts[primary]),
      sourceFor(parts, primary, primary + 1, input), options);
    if (head?.role === AdviceArgumentRole.Substance &&
        head.conceptId === nominal.conceptId) return true;
  }
  return false;
}

/** A declared Result valence can contain a bare lexical predicate. Its
 * complete argument is an alternative to, not a veto on, that independent head.
 * Explicit directives remain separate unless their existing ability license
 * already marks them as a governed finite predicate. */
function governedResultOwnsHead(
  frame: AdviceFrame, parts: Lexeme[], argumentStart: number, start: number, end: number,
  prefix: ReturnType<typeof prefixedActionAt> | undefined, input: string, options?: ParseOptions,
  objectResult?: boolean, formationResult?: boolean
): boolean {
  if (prefix && !((prefix.modality === AdviceModality.Can || prefix.modality === AdviceModality.Could) &&
      actionDirectiveLicenseAt(parts, prefix.actionIndex) === false)) return false;
  for (const result of frame.args) {
    if (result.role !== AdviceArgumentRole.Result || !result.span) continue;
    // A registered state can span several words ("in place"), so a lexical
    // predicate inside it is the state's own word, not an independent head.
    if (objectResult && !prefix && !result.relation &&
        result.span.start <= parts[start].sourceStart && result.span.end === parts[end - 1].sourceEnd &&
        hasAdviceArgumentFacts(result)) return true;
    const until = result.relation === AdviceRelation.Until;
    if (until && result.span.start <= parts[start].sourceStart && parts[end - 1].sourceEnd <= result.span.end) return true;
    if (!until && !(formationResult && !result.relation && hasAdviceArgumentFacts(result))) continue;
    // An independently governed Activity follows the complete Result.
    // The earlier Manner or nominal does not invalidate those two daughters.
    const first = partIndexForAbsoluteSourceStart(parts, result.span.start, 0);
    if (prefix || first === undefined || start < first + 2 ||
        ACTION_COORDINATION_CONNECTORS.has(key(parts[start - 2])) ||
        until && (first <= argumentStart || actionArgumentRelation(key(parts[first - 1])) !== AdviceRelation.Until)) continue;
    const bounds = semanticArgumentBounds(parts, first, start - 1);
    if (bounds.endExclusive <= bounds.start || result.span.end !== parts[bounds.endExclusive - 1].sourceEnd) continue;
    const event = frame.args.find(argument => argument.role === AdviceArgumentRole.Activity);
    if (event?.conceptId &&
        (event.relation === AdviceRelation.Before || event.relation === AdviceRelation.After) &&
        actionArgumentRelation(key(parts[start - 1])) === event.relation &&
        event.span?.start === parts[start].sourceStart && event.span.end === parts[end - 1].sourceEnd &&
        event.span.end === frame.span.end &&
        frame.args.every(argument => argument === result || argument === event ||
          argument.span && argument.span.end <= result.span!.start ||
          !argument.span && argument.role === AdviceArgumentRole.Manner)) {
      // A caller-declared whole nominal still wins over the two daughters.
      return !resolveMedicationInstructionConcept(sourceFor(parts, first, end, input), options) &&
        !resolveMedicationInstructionConcept(canonicalTokenRange(parts, first, end), options);
    }
  }
  return false;
}

/** Keep the source order of a measured noun. Its quantity can touch
 * either edge, but cannot straddle the conjunction or a lexical head. */
function measuredNominalRange(
  parts: Lexeme[], start: number, end: number, amount: AdviceArgument, offset = 0
): { start: number; end: number; suffix?: string } | undefined {
  if (!amount.quantity?.unit || !amount.span) return;
  if (amount.span.start === offset + parts[start].sourceStart) {
    const after = partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, offset);
    if (after === undefined || after >= end) return;
    const first = instructionQuantityNominalStart(parts, after, end);
    return first < end ? { start: first, end } : undefined;
  }
  if (amount.span.end !== offset + parts[end - 1].sourceEnd) return;
  const before = partIndexForAbsoluteSourceStart(parts, amount.span.start, offset);
  return before !== undefined && start < before ? { start, end: before, suffix: amount.text } : undefined;
}

/** A measured but unnamed vehicle can retain a nominal complement.
 * An independent temporal, anatomical or route reading is not a medium. */
function unregisteredMediumNoun(
  parts: Lexeme[], start: number, end: number, options?: ParseOptions, routeEndAt?: RouteEndAt
): boolean {
  for (let p = start; p < end; p++)
    if (parts[p].kind !== LexKind.Word || hasEventTimingMeaning(parts[p]) ||
        hasRouteMeaning(parts[p]) || p + 1 < end && routeEndAt?.(p, true) !== undefined ||
        isBodySiteNominalModifier(key(parts[p])) || getPrimarySiteMeaningCandidate(parts[p]) ||
        weekdayNominalAt({ tokens: parts, options, limit: end }, p) ||
        cadenceBoundaryNominalAt({ tokens: parts, options }, p)) return false;
  return start < end;
}

/** A closed calendar after a measured medium is available to the
 * schedule. Its bound is the measurement or its licensed material head.
 * Retain a complete declared nominal and an open alternative unchanged. */
function measuredMediumBeforeCalendar(
  parts: Lexeme[], start: number, firstEnd: number, end: number, input: string, options?: ParseOptions
): number | undefined {
  for (let at = start; at < firstEnd; at++) {
    const days = weekdayNominalPrefixAt({ tokens: parts, options, limit: end }, at);
    if (!days || days.end < firstEnd) continue;
    if (declaredNominalRole(parts, start, firstEnd, input, options) !== undefined ||
        days.end !== firstEnd && declaredNominalRole(parts, start, days.end, input, options) !== undefined) return;
    if (at === start) return start;
    const role = declaredNominalRole(parts, start, at, input, options);
    if (role === AdviceArgumentRole.Substance || role === AdviceArgumentRole.Material) return at;
  }
}

/** A leading quantity can scope over a choice of material nouns. A
 * separate measured operand keeps its own amount and its own noun.
 * Conjoined nouns retain the location of the first amount without
 * assuming a total or copying it to each conjunct. */
function measuredMediumChoice(
  parts: Lexeme[], members: readonly { start: number; end: number; connector: string }[],
  first: AdviceArgument, input: string, governor: AdviceRelation | undefined,
  hasHead: (start: number, end: number) => boolean, options?: ParseOptions, routeEndAt?: RouteEndAt
): true | AdviceArgument | undefined {
  const type = coordinationConnectorKind(members[1].connector);
  if (type !== "disjunction" && type !== "conjunction") return undefined;
  const components: NonNullable<AdviceArgument["components"]> = [];
  const nouns: TextRange[] = [];
  let licensed = false, separate = false;
  let openUnit: string | undefined;
  for (let i = 0; i < members.length; i++) {
    const member = members[i];
    let start = member.start, end = member.end;
    if (i) {
      if (coordinationConnectorKind(member.connector) !== type) return undefined;
      // Repetition of the same governor gives another complement
      // under that relation. Its place in the coordination is explicit.
      if (governor && actionArgumentRelation(key(parts[start])) === governor) {
        if (++start >= end) return;
        separate = true;
      }
      components.push({ role: "qualifier", text: sourceFor(parts, member.start - 1, start, input) });
    }
    const amount = i ? parseQuantityArgument(parts, start, end, input, 0, options) : first;
    let suffix: string | undefined;
    // A coordinate measurement can share the following nominal only
    // across compatible explicit quantities. No head or unit is borrowed
    // from the medication being prepared.
    if (openUnit && amount?.quantity?.unit !== openUnit) return;
    if (amount) {
      if (amount.quantity?.unit && amount.span?.start === parts[start].sourceStart &&
          amount.span.end === parts[end - 1].sourceEnd && i + 1 < members.length) {
        components.push({ role: "amount", text: amount.text });
        openUnit = amount.quantity.unit;
        separate = true;
        continue;
      }
      const noun = measuredNominalRange(parts, start, end, amount);
      if (!noun) return undefined;
      start = noun.start;
      end = noun.end;
      suffix = noun.suffix;
      if (!suffix) components.push({ role: "amount", text: amount.text });
      if (i || suffix !== undefined) separate = true;
    }
    if (start >= end || hasEventTimingMeaning(parts[start]) || eventTimingExpressionAt(parts, start))
      return undefined;
    const medium: typeof components[number] = { role: "head", text: sourceFor(parts, start, end, input) };
    const role = declaredNominalRole(parts, start, end, input, options, medium);
    if (role === AdviceArgumentRole.Substance || role === AdviceArgumentRole.Material) {
      licensed = true;
      openUnit = undefined;
      nouns.push(rangeFor(parts, start, end, 0));
      // Preserve the licensed components of a complete registered noun
      // even if one of its tokens also has an imperative reading.
      if (hasHead(start, end)) separate = true;
      components.push(medium);
      if (suffix) components.push({ role: "amount", text: suffix });
      continue;
    }
    // Only a leading measure licenses an unregistered material noun.
    // Keep a separate clinical complement outside that position.
    if (role !== undefined || suffix || hasHead(start, end)) return undefined;
    if (!unregisteredMediumNoun(parts, start, end, options, i && amount ? routeEndAt : undefined)) return;
    // As in an individual measured medium, a shared noun need not
    // have a code. Both actual quantities already license that noun.
    if (openUnit) {
      openUnit = undefined;
      licensed = true;
    }
    components.push(medium);
  }
  if (openUnit || !licensed) return undefined;
  if (!separate && type === "disjunction") return true;
  const start = members[0].start, end = members[members.length - 1].end;
  const text = sourceFor(parts, start, end, input);
  return selectMeasuredMaterialGroup({ role: AdviceArgumentRole.Substance, text, normalized: text,
    components, span: rangeFor(parts, start, end, 0) }, nouns);
}

function coordinatedMeasuredMedium(parts: Lexeme[], start: number, end: number, input: string,
  governor: AdviceRelation, options?: ParseOptions, routeEndAt?: RouteEndAt): AdviceArgument | undefined {
  const members = argumentCoordinationMembers(parts, start, end);
  if (members.length < 2 || members[0].start !== start || members[members.length - 1].end !== end ||
      configuredMedium(parts, start, end, end, input, options)) return;
  const quantity = parseQuantityArgument(parts, start, members[0].end, input, 0, options);
  if (!quantity?.quantity?.unit || !quantity.span) return;
  const grouped = measuredMediumChoice(parts, members, quantity, input, governor, (a, b) => {
    for (let i = a; i < b; i++)
      if (actionMatchAt(parts, i, options, false, undefined, false, true, b)) return true;
    return false;
  }, options, routeEndAt);
  return grouped === true ? undefined : grouped;
}

// A registered medium can include the apparent adjunct. Its authored
// name may begin after its own vehicle quantity, as in quantifiedEntityArgument.
function configuredMedium(
  parts: Lexeme[], start: number, stop: number, end: number, input: string, options?: ParseOptions
): boolean {
  const last = semanticArgumentBounds(parts, start, end).endExclusive;
  if (resolveMedicationInstructionConcept(sourceFor(parts, start, last, input), options)) return true;
  const measure = medicationAmountAt({ tokens: parts, options, limit: stop }, start);
  if (!measure?.unit || measure.end >= stop) return false;
  const noun = instructionQuantityNominalStart(parts, measure.end, stop);
  return noun < stop && Boolean(
    resolveMedicationInstructionConcept(sourceFor(parts, noun, last, input), options) ||
    resolveMedicationInstructionConcept(canonicalTokenRange(parts, noun, last), options));
}

function preparedOffsetAt(
  parts: Lexeme[], mediumStart: number, start: number, end: number, input: string, options?: ParseOptions
): boolean {
  const context = { tokens: parts, options, limit: end };
  const measure = eventOffsetQuantityAt(context, start);
  if (!measure || measure.next >= end) return false;
  const relation = actionArgumentRelation(key(parts[measure.next]));
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return false;
  let tail = measuredActionEventEnd(parts, measure.next + 1, relation);
  if (tail === undefined) {
    const window = semanticActivityWindowAt(context, measure.next, true);
    if (!window) return false;
    tail = measure.next + window.tokens.length;
  }
  if (tail !== end && !cadenceBoundaryNominalAt(context, tail)) return false;
  // A caller may register the complete nominal, including a quantity.
  return !resolveMedicationInstructionConcept(sourceFor(parts, mediumStart, measure.next, input), options);
}

/** The original governed Time and its own registered displacement form
 * one complete independent Event; a non-temporal nominal does not. */
function completeMeasuredTimeAt(parts: Lexeme[], start: number, end: number, input: string, options?: ParseOptions): boolean {
  const context = { tokens: parts, options, limit: end };
  const leading = eventOffsetQuantityAt(context, start), governor = leading?.next ?? start;
  if (governor + 1 >= end) return false;
  const relation = actionArgumentRelation(key(parts[governor]));
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return false;
  const time = governedTimeOperand(parts, governor, end, input, options);
  if (!time?.event) return false;
  if (leading) return time.end === end;
  const trailing = time.end < end ? eventOffsetQuantityAt(context, time.end) : undefined;
  return trailing?.next === end && licensesTrailingEventOffset(trailing);
}


const ALL_ACTION_TOKENS_AVAILABLE: ReadonlySet<number> = new Set();

/** Independent lexical head/argument candidates. A grammar-licensed nominal
 * owns its interior before Action admission; independent Action candidates
 * do not consume, negate or complete one another. The chart owns those decisions. */
export function instructionActionLexicalCandidates(
  sourceText: string, options?: ParseOptions, parts = lexInput(sourceText, options),
  routeEndAt?: RouteEndAt, dateSpans?: readonly MedicationDateListMatch[],
  conditionalBoundaryAt?: (index: number) => boolean,
  calendarCycleStarts?: ReadonlySet<number>
): Pick<InstructionActionProgram, "frames" | "interleavedCadences" | "governedElapsedNominals" | "widerResults" | "measuredPurposeReadings"> {
  type Head = { start: number; actionStart: number; argumentStart: number;
    prefix: ReturnType<typeof prefixedActionAt>; match: NonNullable<ReturnType<typeof actionMatchAt>> };
  const heads = new Array<Head | undefined>(parts.length);
  const lexical = { tokens: parts, options, limit: parts.length };
  let nominalStart = 0, nominalEnd = 0;
  let activityDayStarts: Set<number> | undefined;
  for (let start = 0; start < parts.length; start++) {
    // A registered day nominal on the preceding exact Clock owns its
    // Activity as a noun. A separate signed warning can still select
    // its own Day through the ordinary directive construction.
    if (start >= nominalEnd) {
      const day = registeredActivityDayNominalAt(lexical, start);
      if (day && clockOperandEndsAt(parts, start, ALL_ACTION_TOKENS_AVAILABLE)) {
        nominalStart = day.activityStart;
        nominalEnd = day.activityEnd;
        (activityDayStarts ??= new Set()).add(start);
      }
    }
    if (start >= nominalStart && start < nominalEnd) continue;
    const prefix = prefixedActionAt(parts, start, options);
    const match = prefix?.match ?? actionMatchAt(parts, start, options, true, undefined, false, true, parts.length, conditionalBoundaryAt);
    if (!match || actionCandidateIsDoseUnit(parts, start, options) ||
        actionCandidateIsAnchoredSiteModifier(parts, start, options)) continue;
    const actionStart = prefix?.actionIndex ?? start;
    heads[start] = { start, actionStart, argumentStart: actionStart + match.length, prefix, match };
  }
  const frames: AdviceFrame[] = [];
  let interleavedCadences: InstructionActionProgram["interleavedCadences"];
  let governedElapsedNominals: InstructionActionProgram["governedElapsedNominals"];
  let widerResults: InstructionActionProgram["widerResults"];
  let measuredPurposeReadings: InstructionActionProgram["measuredPurposeReadings"];
  let dates: Map<number, MedicationDateListMatch> | undefined;
  let rawStops: Int32Array | undefined, dateStops: Int32Array | undefined, calendarStops: Int32Array | undefined;
  let sequenceStops: Uint8Array | undefined;
  // A separate measured regimen cannot be an argument of a prohibition.
  function measuredCadenceListedAt(index: number, hasQuantity: boolean): boolean {
    let start = index + 1;
    if (parts[index].original === ",") {
      if (coordinationConnectorKind(key(parts[start])) !== "unknown") start++;
    } else if (hasQuantity || coordinationConnectorKind(key(parts[index])) === "unknown") return false;
    const end = explicitDoseLexicalEnd(parts, start, options);
    if (end === undefined || end >= parts.length) return false;
    if (cadenceBoundaryNominalAt({ tokens: parts, options }, end) || isExplicitPrnClauseLead(parts, end)) return true;
    // A dose may name its event before or instead of a cadence.
    let event = end;
    while (event < end + 2 && event < parts.length - 1 &&
        (actionArgumentRelation(key(parts[event])) || INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[event])))) event++;
    return EVENT_TIMING_TOKENS[key(parts[event])] !== undefined;
  }
  function argumentStops(withDates: boolean, withCycles: boolean): Int32Array {
    const previous = withCycles ? calendarStops : withDates ? dateStops : rawStops;
    if (previous) return previous;
    const boundaries = new Int32Array(parts.length + 1);
    // Every lexical Action consults the same registered sequence boundary,
    // including a multi-token linker. Retain one bit per actual source.
    if (!sequenceStops) {
      sequenceStops = new Uint8Array(parts.length);
      // Use the registered prefix already selected for the lexical head.
      // A procedure keeps its normal coordinated object reading. A limit
      // with a measured argument may coordinate two quantities.
      let prohibitionHead = -1, mannerHead = -1, hasQuantity = false;
      for (let i = 0; i < parts.length; i++) {
        const head = heads[i];
        if (head && head.actionStart !== prohibitionHead) {
          // Only a coordinated bare predicate shares this boundary.
          // A procedure with an overt complement selects its own object.
          const shared = prohibitionHead >= 0 && !hasQuantity && !head.prefix &&
            ACTION_COORDINATION_CONNECTORS.has(key(parts[i - 1])) &&
            (parts[head.argumentStart]?.original === "," ||
              coordinationConnectorKind(key(parts[head.argumentStart])) !== "unknown");
          prohibitionHead = shared || head.prefix?.polarity === AdvicePolarity.Negate ||
            head.match.definition.semanticClass === "avoidance" ? head.actionStart : -1;
          // An administration technique with its own complement, such as
          // swallowing whole, cannot also take a comma-listed regimen.
          mannerHead = prohibitionHead < 0 && definitionCanRepresentPrimaryAdministration(head.match.definition) &&
            head.argumentStart < parts.length && parts[head.argumentStart].original !== "," ? head.actionStart : -1;
          hasQuantity = false;
        }
        if (sequenceConnectorEnd(parts, i) !== undefined ||
            (prohibitionHead >= 0 || mannerHead >= 0 && !hasQuantity && parts[i].original === ",") &&
            measuredCadenceListedAt(i, hasQuantity)) sequenceStops[i] = 1;
        if (prohibitionHead < 0 && mannerHead < 0) continue;
        if (sequenceStops[i] || /^[,;.!?:]$/u.test(parts[i].original)) prohibitionHead = mannerHead = -1;
        else if (parts[i].kind === "NUMBER" || parts[i].kind === "NUMBER_RANGE") hasQuantity = true;
      }
    }
    let next = parts.length;
    boundaries[next] = next;
    for (let i = next - 1; i >= 0; i--) {
      const part = parts[i];
      const date = withDates ? dates?.get(part.sourceStart) : undefined;
      if (sequenceStops[i] || /^[;.!?]$/u.test(part.lower) ||
          withCycles && calendarCycleStarts?.has(part.sourceStart) ||
          date && (date.explicitLead || date.events.length)) next = i;
      boundaries[i] = next;
    }
    if (withCycles) calendarStops = boundaries;
    else if (withDates) dateStops = boundaries;
    else rawStops = boundaries;
    return boundaries;
  }
  let conceptWords: string[] | undefined, conceptWordOffsets: Int32Array | undefined;
  function completeConcept(start: number, end: number) {
    if (!conceptWords || !conceptWordOffsets) {
      const words: string[] = [], offsets = new Int32Array(parts.length + 1);
      for (let i = 0; i < parts.length; i++) {
        offsets[i] = words.length;
        const part = normalizeConceptSurface(key(parts[i]));
        if (part) for (const word of part.split(" ")) words.push(word);
      }
      offsets[parts.length] = words.length;
      conceptWords = words;
      conceptWordOffsets = offsets;
    }
    const from = conceptWordOffsets[start], to = conceptWordOffsets[end];
    if (from === to || to - from > medicationInstructionConceptSpanLimit(conceptWords[from], options)) return;
    // Same normalized dictionary lookup; only a registered lexical
    // span can justify constructing the source phrase at this head.
    return resolveMedicationInstructionConcept(conceptWords.slice(from, to).join(" "), options);
  }
  // A competing head at a directive boundary excludes the bare Object
  // and quantified Material readings in governedNominalOwnsHead. To
  // survive the ownership test a wider frame still needs a Result, a
  // configured primary, or a declared nominal covering that head.
  let unowned: Int32Array | undefined;
  let resultAt: Int32Array | undefined;
  function canOwnDirective(index: number, first: number, end: number, definition: ActionDefinition) {
    if (!actionAtDirectiveBoundary(parts, index) || definition.semanticClass === "avoidance" ||
        definition.argumentParserConfig?.objectResult ||
        definition.argumentParserConfig?.primaryConcepts?.length) return true;
    // completeConcept has already indexed the words of this open head.
    const words = conceptWords!, offsets = conceptWordOffsets!;
    if (!unowned || !resultAt) {
      unowned = new Int32Array(parts.length + 1);
      let reach = 0;
      resultAt = new Int32Array(parts.length + 1);
      for (let i = 0; i < parts.length; i++) {
        const surface = key(parts[i]);
        resultAt[i + 1] = resolveActionRelationSurfaceCandidates(surface).indexOf(AdviceRelation.Until) >= 0
          ? i + 1 : resultAt[i];
        const head = heads[i];
        if (head) {
          let last = head.argumentStart;
          // Lexical splits of one source token share the same end.
          while (last > i + 1 && parts[last - 2].sourceEnd === parts[last - 1].sourceEnd) last--;
          if (reach < offsets[last]) unowned[i] = i + 1;
        }
        const relation = actionArgumentRelation(surface);
        const from = offsets[i + 1];
        if (relation && nominalGovernor(relation) && from < words.length) {
          const stock = from + medicationInstructionConceptSpanLimit(words[from]);
          const limit = Math.min(words.length, from + medicationInstructionConceptSpanLimit(words[from], options));
          let phrase = "";
          for (let at = from; at < limit; at++) {
            phrase = at === from ? words[at] : phrase + " " + words[at];
            if (at >= stock && !registeredConceptSurfaceState(phrase, options)) break;
            if (resolveMedicationInstructionConcept(phrase, options)) reach = Math.max(reach, at + 1);
          }
        }
      }
      // A licensed nominal can include a first action word. It must
      // also account for every later competing head in this frame.
      unowned[parts.length] = parts.length + 1;
      for (let i = parts.length - 1; i >= 0; i--) {
        if (!unowned[i]) unowned[i] = unowned[i + 1];
      }
    }
    // Until must precede the governed Result. A later postposed
    // result cannot cover a head earlier than its own governor.
    const at = unowned[index] - 1;
    if (at >= end || resultAt[at] > first) return true;
    if (actionAtDirectiveBoundary(parts, at)) return false;
    // A non-initial predicate can be a qualifier on a measured
    // material, or a word in an untyped direct object's complement.
    return !definition.argumentParser || definition.argumentParser === "default" ||
      !!parseQuantityArgument(parts, first, at, sourceText, 0, options);
  }
  for (const head of heads) {
    if (!head) continue;
    const { start, actionStart, argumentStart, prefix, match } = head;
    const definition = match.definition;
    const calendarAmount = (dateSpans?.length || calendarCycleStarts?.size) && definition.semanticClass === "administration" &&
      !definition.administrationDurationIntroducers?.length &&
      !prefix && !definition.argumentParserConfig?.medicationConditionEffect && argumentStart < parts.length
      ? medicationAmountAt({ tokens: parts, options }, argumentStart) : undefined;
    if (!dates && dateSpans?.length && (calendarAmount?.unit || definition.semanticClass === "repeat")) {
      dates = new Map();
      for (const date of dateSpans) if (!dates.has(date.start)) dates.set(date.start, date);
    }
    // Boundary identity is shared across lexical heads. A head still
    // decides whether its actual date or dotted operand can extend it.
    const stops = argumentStops(!!dates && (!!calendarAmount?.unit || definition.semanticClass === "repeat"),
      !!calendarAmount?.unit && !!calendarCycleStarts?.size);
    let end = argumentStart;
    while (end < parts.length) {
      end = stops[end];
      if (end >= parts.length || sequenceStops![end]) break;
      // A marked Date is a separate chart constituent, not part of the
      // lexical action. The measured head may also own intervening
      // arguments; adjacency to its Amount is not required.
      if (calendarAmount?.unit && end >= calendarAmount.end) {
        // A registered calendar enumeration owns its entire source, even
        // when its dates cannot execute. The measured Action ends before it.
        if (calendarCycleStarts?.has(parts[end].sourceStart)) break;
        const date = dates?.get(parts[end].sourceStart);
        if (date?.explicitLead) {
          // A complete quantity range can overlap a short numeric date
          // after a governed Activity. Intervening arguments alone never
          // disqualify a stated calendar start or end.
          if (end === calendarAmount.end || !MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[end]))) break;
          const context = { tokens: parts, options, limit: parts.length };
          const maximum = maximumCountLeadAt(context, end);
          if (!maximum || !maximumRangeAt(context, maximum)) break;
        }
      }
      // A recognized date owns its internal punctuation, including
      // the periods of a dotted month abbreviation.
      if (dates && definition.semanticClass === "repeat") {
        const date = dates.get(parts[end].sourceStart);
        if (date && (date.explicitLead || date.events.length)) {
          const until = date.eventChoice?.end ?? date.end;
          while (end < parts.length && parts[end].sourceStart < until) end++;
          continue;
        }
      }
      if (/^[;.!?]$/u.test(parts[end].lower)) {
        // A registered dotted clock unit can precede the selected
        // calendar. A sentence stop still ends the action normally.
        const withholding = definition.argumentParserConfig?.medicationConditionEffect ||
          prefix?.polarity === AdvicePolarity.Negate && definition.semanticClass === "administration";
        if (withholding && parts[end].lower === "." &&
            end >= argumentStart + 2 && parts[end - 1].clockSuffixLength === 2 &&
            parseClockAt(parts, end - 2, end + 1)?.tokens.length === 3) {
          end++;
          const marker = end < parts.length && actionArgumentRelation(key(parts[end]));
          const first = marker === AdviceRelation.On || marker === AdviceRelation.In ? end + 1 : end;
          if (!weekdayNominalAt({ tokens: parts, options }, first)) break;
          continue;
        }
        if (parts[end].lower !== "." || !dottedDoseUnitAt(parts, end - 1)) break;
        // The same selected window can follow a registered unit period.
        if (prefix?.polarity === AdvicePolarity.Negate && definition.semanticClass === "administration" &&
            end + 1 < parts.length && end > argumentStart) {
          const amount = parseQuantityArgument(parts, argumentStart, end, sourceText, 0, options);
          if (comparativeDoseWindow({ parts, argumentStart, segmentEnd: stops[end + 1],
              input: sourceText, offset: 0, options, amount }, true)) {
            end++;
            continue;
          }
        }
        // A measured Material can continue into its nominal complement.
        // A transfer licenses a locative complement after its own Amount.
        // Neither license extends to a following independent directive.
        const connector = end + 2 < parts.length ? key(parts[end + 1]) : undefined;
        if ((definition.argumentParser === "mix-substance" || definition.argumentParser === "amount-material-destination") &&
            !heads[end + 1]) {
          const days = weekdayNominalPrefixAt({ tokens: parts, options }, end + 1);
          if (days) { end++; continue; }
        }
        if (connector && definition.argumentParser === "mix-substance" &&
            isInstructionQuantityNominalConnector(connector)) { end++; continue; }
        // A measured preparation can select its own instrumental nominal
        // after the unit period. A new directive still opens its own clause.
        if (connector && definition.argumentParser === "object-amount-material" &&
            relationHasGrammarFeature(actionArgumentRelation(connector), "accompanimentComplement") && !heads[end + 2]) { end++; continue; }
        if (withholding && end === explicitDoseLexicalEnd(parts, argumentStart, options, end)) {
          if (framedClockRangeAt(parts, end + 1) || clockRangeAt(parts, end + 1) ||
              incompleteClockRangeAt({ tokens: parts, options }, end + 1)) { end++; continue; }
          if (connector && isInstructionQuantityNominalConnector(connector) && !heads[end + 2]) { end++; continue; }
          // In a joined script a single nominal may be split across
          // adjacent words. Require a distinct local Time after the noun.
          const next = parts[end + 1];
          if (next?.kind === LexKind.Word && !heads[end + 1] && !actionArgumentRelation(key(next)) &&
              !cadenceBoundaryNominalAt({ tokens: parts, options }, end + 1) &&
              shouldJoinAdjacentSourceTokens(parts[end - 1].original, next.original)) {
            let after = end + 2;
            while (after < parts.length && parts[after].kind === LexKind.Word && !heads[after] &&
                parts[after].sourceStart === parts[after - 1].sourceEnd &&
                !actionArgumentRelation(key(parts[after])) && !cadenceBoundaryNominalAt({ tokens: parts, options }, after))
              after++;
            if (after < parts.length && (cadenceBoundaryNominalAt({ tokens: parts, options }, after) ||
                CLOCK_LEAD_TOKENS.has(key(parts[after])) && parseClockAt(parts, after + 1, parts.length) ||
                framedClockRangeAt(parts, after, stops[after]))) { end++; continue; }
          }
        }
        // A following cadence is a separate daughter. The abbreviated
        // administered quantity can finish at its own registered punctuation.
        if (definitionCanRepresentPrimaryAdministration(definition) && !heads[end + 1] &&
            (cadenceBoundaryNominalAt({ tokens: parts, options }, end + 1) ||
              routeEndAt?.(end + 1, false, definition.verbRouteHint) !== undefined)) { end++; break; }
        // An explicit PRN may follow an abbreviated Amount. Keep the
        // sentence boundary if the predicate can select its own Action.
        const conditionalTail = withholding && !heads[end + 1] && connector &&
          relationHasGrammarFeature(actionArgumentRelation(connector), "conditionalTail") &&
          end === explicitDoseLexicalEnd(parts, argumentStart, options, end);
        if (conditionalTail || definitionCanRepresentPrimaryAdministration(definition) &&
            isExplicitPrnClauseLead(parts, end + 1)) {
          const stop = stops[end + 1];
          let next = end + 1;
          while (next < stop && !heads[next]) next++;
          if (next === stop) { end++; break; }
          if (conditionalTail) break;
        }
        // An abbreviated quantity can end a longer direct nominal.
        // The Repeat still licenses its own measured interval across
        // that period, up to the next independent instruction.
        if (connector && definition.semanticClass === "repeat") {
          const relation = actionArgumentRelation(connector);
          if (relation === AdviceRelation.After || relation === AdviceRelation.In) {
            const interval = durationArgumentAt(parts, end + 2, parts.length, sourceText, 0);
            const stop = interval?.span && partIndexAfterAbsoluteSourceEnd(parts, interval.span.end, 0, end + 2);
            if (stop !== undefined && !heads[stop] &&
                (elapsedArgumentEndsAt(parts, stop, options) || MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[stop])))) {
              end++;
              continue;
            }
          }
        }
        if (end !== explicitDoseLexicalEnd(parts, argumentStart, options, end)) break;
        if (connector && definition.argumentParser === "theme-destination-amount" &&
            relationHasSemanticClass(actionArgumentRelation(connector), "locative")) { end++; continue; }
        if (withholding) {
          // A separate cadence leaves the unit period on the measure.
          if (!heads[end + 1] && cadenceBoundaryNominalAt({ tokens: parts, options }, end + 1)) { end++; break; }
          const relation = parts[end + 1] && actionArgumentRelation(key(parts[end + 1]));
          const calendar = weekdayNominalAt({ tokens: parts, options },
            end + (relation === AdviceRelation.On || relation === AdviceRelation.In ? 2 : 1));
          if (!calendar || heads[calendar.end]) break;
        } else if (definition.argumentParser !== "amount-duration" ||
            !elapsedAfterCadence(parts, actionStart, argumentStart, end + 1, sourceText, 0, options)) break;
      }
      end++;
    }
    // An exact registered nominal is one lexical alternative even when one
    // of its words also names an action. Its complete provider meaning wins.
    const objectEnd = definition.semanticClass === "repeat"
      ? registeredArgumentEnd(parts, argumentStart, end, sourceText, options, AdviceArgumentRole.Object) : argumentStart;
    const wholeNominal = argumentStart < end && (objectEnd === end || !!completeConcept(argumentStart, end));
    // A coordinator cannot begin an unregistered direct nominal with no left
    // member. Retain its separate opaque-tail alternative before closing the
    // bare head below; a complete configured nominal keeps its own precedence.
    // The connector construction admits punctuation plus an overt coordinator
    // as one linker. The same linker cannot become this head's direct Object.
    const leadingCoordinationStart = !wholeNominal && argumentStart + 1 < end &&
      key(parts[argumentStart]) === "," ? argumentStart + 1 : argumentStart;
    const leadingCoordination = !wholeNominal && leadingCoordinationStart < end
      ? coordinationConnectorKind(key(parts[leadingCoordinationStart])) : "unknown";
    const primary = definitionCanRepresentPrimaryAdministration(definition);
    // The same Amount can be introduced by a neutral medication noun
    // and a per-dose marker. A following Route still starts at its end.
    let doseStart = argumentStart;
    if (primary && !wholeNominal && doseStart < end) {
      if (MEDICATION_OBJECT_FILLERS.has(key(parts[doseStart]))) doseStart++;
      if (doseStart < end && key(parts[doseStart]) === "per-dose") doseStart++;
    }
    const measured = !wholeNominal && objectEnd === argumentStart && leadingCoordination === "unknown" && doseStart < end &&
      (primary || definition.definesDose && definition.acceptsAmount)
      ? medicationAmountAt({ tokens: parts, options, limit: end }, doseStart) : undefined;
    const dependentRepeat = objectEnd > argumentStart ||
      dependentRepeatPosition(definition, parts, argumentStart, end, options);
    // A complete measured nominal closes before an occurrence count
    // just as it closes before a course. A registered Object remains
    // a separate constituent even if its name begins with a measure.
    const repeatAmount = definition.semanticClass === "repeat" && !wholeNominal && objectEnd === argumentStart &&
      acceptsElidedRepeatDose(definition) && (definition.definesDose || definition.acceptsAmount === undefined)
      ? measured ?? medicationAmountAt({ tokens: parts, options, limit: end }, argumentStart) : undefined;
    const primaryAmount = primary ? measured : undefined;
    const productStart = definition.argumentParser === "object-amount-material" && measured?.unit
      ? instructionQuantityNominalStart(parts, measured.end, end) : undefined;
    const undosed = routeEndAt && !wholeNominal && primary && definition.administrationMethod &&
      !measured && argumentStart < end && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate;
    // A declared participant can precede its Amount. Only its exact registered
    // lexical prefix is eligible; a longer registered noun owns its interior.
    let participantMeasureEnd = doseStart > argumentStart && measured?.unit ? measured.end : undefined;
    if (undosed) {
      const last = Math.min(end - 1, argumentStart + medicationInstructionConceptSpanLimit(key(parts[argumentStart]), options));
      for (let at = last; at > argumentStart; at--) {
        const noun = completeConcept(argumentStart, at);
        if (!noun) continue;
        if (measuredParticipantRole(noun.role)) {
          const measure = medicationAmountAt({ tokens: parts, options, limit: end }, at);
          if (measure?.unit) participantMeasureEnd = measure.end;
        }
        break;
      }
    }
    const mannerLimit = undosed && definition.applicationVerb
      ? argumentStart + medicationInstructionConceptSpanLimit(key(parts[argumentStart]), options) : argumentStart;
    let elapsed: ReturnType<typeof elapsedAfterCadence>;
    let pendingCalendar: TextRange | undefined;
    let governedNominal: ReturnType<typeof buildActionFrame>;
    let preparationCadence: TextRange | undefined;
    let preparedMedium: AdviceArgument | undefined;
    let terminalMethodManner: AdviceArgument | undefined;
    let completedValence: ReturnType<typeof buildActionFrame>;
    let checkedSiteBoundary = false;
    let measuredSiteCoordinator: number | undefined;
    let checkedMeasuredTimeBoundary = false;
    let firstUnresolvedPoint: TextRange | false | undefined;
    let measuredTimeBeforeEllipsis: ReturnType<typeof buildActionFrame>;
    let atomicMeasuredTimeEnd: number | false | undefined;
    let coordinatedTimeEnd: number | undefined;
    let checkedMeasuredSiteBoundary = false;
    let indicatedAmount: { complete: NonNullable<typeof completedValence>; end: number } | undefined;
    let alternativeResultEnd: number | undefined;
    let repeatedNoun: { end: number; labels?: Record<string, string> } | undefined;
    let elapsedRepeatCandidate: ReturnType<typeof buildActionFrame>;
    let measuredReference: AdviceArgument | undefined;
    let referenceCadence: AdviceArgument | undefined;
    // An Action can itself supply a governed Activity nominal. A bare
    // procedure cannot absorb a separate medication maximum as an Object.
    const governingRelation = !measured && start > 0 ? actionArgumentRelation(key(parts[start - 1])) : undefined;
    let activityRelationStart: number | undefined;
    let resultRelationStart: number | undefined;
    let purpose: ReturnType<typeof timedActivityNominalAt>;
    let measuredProductNominal: ReturnType<typeof buildActionFrame>;
    let accompanimentRelationStart: number | undefined;
    let measuredAccompaniment: { start: number; end: number; amount: number } | undefined;
    let mediumStart = incorporatesMedium(definition, parts, actionStart, argumentStart)
      ? argumentStart : undefined;
    let quantifiedActivity: ReturnType<typeof quantifiedWorkflowActivityAt>;
    let negativeAlternativeStarts: number[] | undefined;
    let coordinatedNominalStarts: number[] | undefined;
    const withholdingAlternative = !wholeNominal &&
      (definition.argumentParserConfig?.medicationConditionEffect === "withhold" ||
       prefix?.polarity === AdvicePolarity.Negate && definitionCanRepresentPrimaryAdministration(definition))
      ? medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(sourceText)).boundaries.alternative
      : undefined;
    const calendarCue = primary && !wholeNominal && argumentStart + 4 < end
      ? medicationConditionLexicalFeatures(options?.locale).calendar.startCue : undefined;
    let courseDurationEnd = argumentStart;
    let localCourseCut: { start: number; end: number } | undefined;
    let reachedMeasuredMemberBoundary = false;
    let sharedClockMember: { stop: number; amountEnd: number } | undefined;
    let positionedCalendarMember: ReturnType<typeof buildActionFrame>;
    let checkedPositionedCalendarBoundary = false;
    let sharedCourseSelected = false;
    let cadenceBoundary: number | undefined;
    let repeatNeed: number | undefined, repeatIntervalEnd: number | undefined;
    // A bare Action can enter native composition before its Time. A
    // complete Event followed by an independent adjunct licenses both
    // the closed lexical Action + Time and the bare Action. The outer
    // lexical boundary can already stop at the start of a Guard.
    const governedTime = !prefix && !wholeNominal && argumentStart < end
      ? governedTimeOperand(parts, argumentStart, end, sourceText, options) : undefined;
    const localTimeBeforeAdjunct = governedTime?.event && governedTime.end < parts.length &&
      (governedTime.end < end && !PRN_STANDALONE_REASON_LEADS.has(key(parts[governedTime.end])) &&
        isExplicitPrnClauseLead(parts, governedTime.end) ||
        start > 0 && coordinationConnectorKind(key(parts[start - 1])) === "disjunction" &&
          relationHasGrammarFeature(actionArgumentRelation(key(parts[governedTime.end])), "conditionalTail"));
    if (localTimeBeforeAdjunct) end = governedTime.end;
    if (!wholeNominal) for (let index = objectEnd; index < end; index++) {
      // The same registered elided Amount and its period are complements of an
      // explicitly withheld administration, not another executable regimen.
      if (parts[index].distributivePeriod &&
          isMedicationWithholdingHeadCandidate(definition, prefix?.polarity === AdvicePolarity.Negate)) {
        const counted = cadenceFirstImplicitSingleDoseAt({ tokens: parts, options, limit: end }, index);
        if (counted?.end === end) {
          const time = cadenceTimeArgument(counted.schedule, rangeFor(parts, index, index + 1, 0),
            sourceFor(parts, index, index + 1, sourceText));
          if (time.coding?.code) time.i18n = cadenceArgumentLabels(time.coding.code);
          const amount: AdviceArgument = { role: AdviceArgumentRole.Amount, quantity: counted.dose,
            normalized: counted.dose.unit, text: sourceFor(parts, index + 1, end, sourceText),
            span: rangeFor(parts, index + 1, end, 0) };
          const noun = index > argumentStart
            ? argumentFromParts(parts, argumentStart, index, sourceText, undefined, options) : undefined;
          if (index === argumentStart || noun?.conceptId) {
            const owner = buildActionFrame(parts, start, end, argumentStart, sourceText, 0, 0, options, prefix,
              undefined, { start: index, args: [amount, time], nominal: noun && { role: noun.role, conceptId: noun.conceptId } },
              elapsed, match, routeEndAt);
            if (owner) { completedValence = owner; break; }
          }
        }
      }
      // A delimited fronted Clock selects the following Action. Keep it
      // out of the preceding lexical frame, which would otherwise assign
      // one point twice when the two clauses are selected.
      if (parts[index].original === "," && index + 2 < end) {
        const lead = key(parts[index + 1]);
        const relation = actionArgumentRelation(lead);
        const point = (CLOCK_LEAD_TOKENS.has(lead) || relation === AdviceRelation.Before ||
          relation === AdviceRelation.After) && parseClockAt(parts, index + 2);
        if (point && heads[index + 2 + point.tokens.length]) {
          end = index;
          break;
        }
      }
      // An independently measured following Method can receive its
      // own fronted Time without a separator. The preceding measured
      // Site must already end in its own completely selected Time, and
      // the following measured Site must be distinct and still unpositioned.
      if (primary && argumentStart + 2 < index && !prefix?.modality &&
          prefix?.polarity !== AdvicePolarity.Negate) {
        const position = governedTimeOperand(parts, index, end, sourceText, options);
        const next = position && heads[position.end];
        if (next && next.argumentStart < parts.length && !next.prefix?.polarity && !next.prefix?.modality &&
            definitionCanRepresentPrimaryAdministration(next.match.definition)) {
          const complete = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
            options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
          const selectedSite = complete?.frame.args.find(arg => arg.role === AdviceArgumentRole.Site && !!arg.coding?.code);
          if (complete && selectedSite &&
              complete.frame.args.some(arg => arg.role === AdviceArgumentRole.Time && arg.span?.end === parts[index - 1].sourceEnd) &&
              complete.frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && !!arg.quantity?.unit)) {
            let nextEnd = next.argumentStart;
            while (nextEnd < stops[next.argumentStart] && !heads[nextEnd]) nextEnd++;
            if (nextEnd > next.argumentStart) {
              const successor = buildActionFrame(parts, next.start, nextEnd, next.argumentStart, sourceText, 0, 0,
                options, next.prefix, undefined, undefined, undefined, next.match, routeEndAt);
              const nextSite = successor?.frame.args.find(arg => arg.role === AdviceArgumentRole.Site && !!arg.coding?.code);
              if (successor && nextSite &&
                  (nextSite.coding?.code !== selectedSite.coding?.code || nextSite.coding?.system !== selectedSite.coding?.system) &&
                  !successor.frame.args.some(arg => arg.role === AdviceArgumentRole.Time) &&
                  successor.frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && !!arg.quantity?.unit)) {
                completedValence = complete;
                end = index;
                break;
              }
            }
          }
        }
      }
      // A complete activity with a selected point or course can take
      // an adjacent indication. Its lexical span ends before that Manner.
      if (definition.procedural && definition.semanticClass === "activity" &&
          index > argumentStart && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          !PRN_STANDALONE_REASON_LEADS.has(key(parts[index])) && isExplicitPrnClauseLead(parts, index)) {
        const complete = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
          options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
        const args = complete?.frame.args;
        // A selected Amount can end immediately before an indication.
        // Keep the longer nominal in competition until its provider has
        // resolved all arguments, including a possible qualified Object.
        if (!indicatedAmount && complete && definition.definesDose && args?.[0]?.role === AdviceArgumentRole.Amount &&
            args[0].quantity?.unit && args.some(arg => arg.span?.end === parts[index - 1].sourceEnd &&
              (arg === args[0] || arg.role === AdviceArgumentRole.Time)))
          indicatedAmount = { complete, end: index };
        if (args?.[0]?.role === AdviceArgumentRole.Object &&
            args.some(arg => arg.span?.end === parts[index - 1].sourceEnd &&
              (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Duration &&
                arg.quantity && arg.relation === AdviceRelation.For))) {
          completedValence = complete;
          end = index;
          break;
        }
      }
      // An explicit PRN and an elapsed complement select distinct
      // arguments of Repeat, in either order. The full registered
      // nominal retains lexical priority over an internal lead.
      if (definition.semanticClass === "repeat") {
        const lower = key(parts[index]);
        const bare = index === argumentStart;
        if (!bare && repeatAmount?.unit && repeatAmount.end === index &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
          const point = repeatPositionLimit(parts, index, end, sourceText, options);
          if (point) {
            if (!dependentRepeat && !point.activity) {
              end = index;
              break;
            }
            const selected = buildActionFrame(parts, start, point.end, argumentStart, sourceText, 0, 0,
              options, prefix, measuredReference, point, elapsed, match, routeEndAt);
            if (selected) {
              completedValence = selected;
              end = point.end;
              break;
            }
          }
        }
        if ((bare || dependentRepeat) && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
          // A dependent Repeat needs a preceding dose and a compatible
          // direct nominal to open a scheduled stage. Otherwise both
          // time complements stay with their governing action.
          const local = repeatNeed === undefined && (!acceptsElidedRepeatDose(definition) ||
            !definition.definesDose && !start || !bare && !repeatAmount?.unit);
          const directMeasure = !bare && !!repeatAmount?.unit && repeatAmount.end === index;
          const adjunct = qualifiedRecurrenceTiming(parts, index, end, sourceText, local, directMeasure, bare, dates, options);
          if (adjunct) {
            const selected = buildActionFrame(parts, start, adjunct.end, argumentStart, sourceText, 0, 0,
              options, prefix, measuredReference, adjunct, elapsed, match, routeEndAt);
            if (selected) {
              completedValence = selected;
              end = adjunct.end;
              break;
            }
          }
        }
        // An unguarded Repeat with an explicit measure can select the
        // same scheduled course as a bare Repeat. An explicitly
        // procedural Amount or Object keeps its own course instead.
        if ((bare || repeatAmount?.unit && repeatAmount.end === index) &&
            !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
          const context = { tokens: parts, options, limit: end };
          const count = markedCountNominalAt(context, index);
          const course = !count && DURATION_LEAD_TOKENS.has(lower)
            ? durationNominalAt(parts, index, end) : undefined;
          const cap = !course && !count && MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(lower)
            ? maximumConstituentAt(context, index) : undefined;
          const after = count?.value ? count.end : course ? index + course.tokens.length
            : cap?.kind === "occurrence" && (!cap.period || "period" in cap.period) ? index + cap.tokens.length : undefined;
          const intervalStart = cap && after !== undefined && after + 1 < end && key(parts[after]) === "," ? after + 1 : after;
          const boundary = intervalStart !== undefined && intervalStart < end ? closedCadenceNominalEnd(context, intervalStart) : undefined;
          // A dose-defining head can measure its own nominal. A
          // following ceiling alone still cannot schedule that Dose.
          // The period belongs to the maximum unless a separate
          // recurrence licenses the independently measured action.
          const direct = !dependentRepeat && !bare && boundary === undefined;
          const elapsedLead = direct && resolveActionRelationSurface(lower, ["temporal"]);
          if (direct && (course || cap?.kind === "occurrence" &&
              cap.period && "period" in cap.period && cap.headStart === index ||
              elapsedLead === AdviceRelation.In || elapsedLead === AdviceRelation.After)) {
            const limit = boundedRepeatTiming(parts, index, end, sourceText, options, undefined, false, false);
            if (limit && limit.args.length <= 2 && dependentRepeatLimit(limit.args[0], limit.args[1])) {
              const next = limit.end;
              const position = next < end && eventOffsetQuantityAt(context, next) || undefined;
              const at = position?.next ?? next;
              if (at < end && (eventTimingExpressionAt(parts, at) ||
                  relationHasGrammarFeature(actionArgumentRelation(key(parts[at])), "timeComplement") &&
                    eventTimingExpressionAt(parts, at + 1) ||
                  !position && referenceClocksAt(parts, next, sourceText, 0, options, end))) {
                end = index;
                break;
              }
              const selected = buildActionFrame(parts, start, limit.end, argumentStart, sourceText, 0, 0,
                options, prefix, measuredReference, limit, elapsed, match, routeEndAt);
              if (selected) {
                completedValence = selected;
                end = limit.end;
                break;
              }
            }
          }
          // Retain any local condition or remaining adjunct on Repeat.
          // A delimiter may precede a sequencer. Only a medication
          // recipient can close on a conjunct with a new directive.
          const shared = boundary !== undefined && boundary < parts.length && acceptsElidedRepeatDose(definition);
          const next = shared && isPunctuation(key(parts[boundary])) ? boundary + 1 : boundary;
          // An independently dose-defining head takes the following
          // indication on its own scheduled administration. Its count
          // cannot also be an Object of that head.
          const indicatedDose = !dependentRepeat && repeatAmount?.unit && repeatAmount.end === index &&
            boundary !== undefined && boundary < end && (isAdviceConditionCue(key(parts[boundary])) ||
              isExplicitPrnClauseLead(parts, boundary) || repeatPurposeAt(parts, boundary) ||
              delimitedRepeatIndication(parts, boundary));
          if (next !== undefined && (indicatedDose || next === parts.length || sequenceConnectorEnd(parts, next) !== undefined ||
              shared && next + 1 < parts.length && coordinationConnectorKind(key(parts[next])) === "conjunction" &&
              actionMatchAt(parts, next + 1, options))) {
            end = index;
            break;
          }
        }
        const purpose = index > argumentStart && (dependentRepeat && repeatPurposeAt(parts, index) ||
          !dependentRepeat && measured?.unit && definition.definesDose && delimitedRepeatIndication(parts, index));
        if (purpose || !PRN_STANDALONE_REASON_LEADS.has(lower) && isExplicitPrnClauseLead(parts, index)) {
          // A dose-licensing Repeat may already have completed its
          // measured nominal. PRN cannot extend that same Amount.
          if (!purpose && (objectEnd > argumentStart && objectEnd === index || repeatIntervalEnd === index ||
              measured?.unit && definition.definesDose &&
              measured.end === index && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate)) {
            end = index;
            break;
          }
          // A selected clock, Event or WITH complement can
          // close before its own indication. The companion
          // belongs to the same non-dosing direct nominal.
          if (index > argumentStart && (dependentRepeat || measured?.unit) &&
              !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
            const complete = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
              options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
            const args = complete?.frame.args;
            if (args && args.length >= 2 && args.some(arg => arg.span?.end === parts[index - 1].sourceEnd &&
                (isIndicatedRepeatEvent(arg) || dependentRepeat && repeatCourse(arg) &&
                  args.some(time => time.authoredPhrase && isLocalRepeatEvent(time)) ||
                 dependentRepeat && repeatAccompaniment(arg) &&
                  (args.length === 2 || args.some(time => isClockTimeArgument(time) ||
                    time.authoredPhrase && isLocalRepeatEvent(time))))) &&
                args.some(arg => arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Amount ||
                  repeatMedicationReference(arg))) {
              // Only a lead outside the selected, registered WITH nominal
              // can close this Action for an independent indication.
              if (dependentRepeat && accompanimentRelationStart !== undefined && options?.instructionConceptMap) {
                const first = accompanimentRelationStart + 1;
                const begin = parts[first].sourceStart, finish = parts[index - 1].sourceEnd;
                const companion = args.findIndex(arg => repeatAccompaniment(arg) &&
                  arg.span?.start === begin && arg.span.end === finish);
                if (companion >= 0) {
                  const extent = registeredArgumentEnd(parts, first, end, sourceText, options, args[companion].role);
                  const enlarged = extent > index && buildActionFrame(parts, start, extent, argumentStart, sourceText, 0, 0,
                    options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
                  const full = enlarged ? enlarged.frame.args : undefined;
                  const owned = full?.[companion];
                  if (full?.length === args.length && owned?.span?.start === begin &&
                      owned.span.end === parts[extent - 1].sourceEnd && repeatAccompaniment(owned) &&
                      owned.role === args[companion].role &&
                      args.every((arg, i) => i === companion || equalStructuredValues(arg, full[i]))) {
                    // Resume at the actual nominal edge; an exterior PRN
                    // still reaches the same original indication receiver.
                    index = extent - 1;
                    continue;
                  }
                }
              }
              completedValence = complete;
              end = index;
              break;
            }
          }
          if (!purpose) repeatNeed = index;
        }
        // A measured administration can take a quantified position
        // followed by an independent cadence. Close on the Amount so
        // both temporal daughters select this same administration.
        if (measured?.unit && measured.end === index && definition.definesDose && !dependentRepeat &&
            !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
            EVERY_INTERVAL_TOKENS.has(lower)) {
          const time = recurringEventAt(parts, index, end, sourceText, 0, options, true);
          if (time && time.end < end) {
            const bound = durationNominalAt(parts, time.end, end);
            const next = bound?.synsem.head.schedule?.duration ? bound.span.end : time.end;
            if (next < end && closedCadenceNominalEnd({ tokens: parts, options, limit: end }, next) !== undefined) {
              end = index;
              break;
            }
          }
        }
        // A complete quantified Event selects its own time nominal.
        // An explicit indication follows that constituent, outside the
        // direct Object. An unregistered suffix still belongs to the Object.
        if (index > argumentStart && dependentRepeat && !prefix?.modality &&
            prefix?.polarity !== AdvicePolarity.Negate && (EVERY_INTERVAL_TOKENS.has(lower) || weeklyWeekdayFromSurface(lower))) {
          if (options?.instructionConceptMap) {
            const registered = registeredArgumentEnd(parts, index, end, sourceText, options, AdviceArgumentRole.Object);
            if (registered > index) {
              index = registered - 1;
              continue;
            }
          }
          const time = recurringEventAt(parts, index, end, sourceText, 0, options, true);
          if (time?.end === end && repeatNumeral(parts, argumentStart, index, options)) break;
          // Only the adjacent duration can extend the selected Event.
          // A later measure may belong to the reason's own predicate.
          if (time && time.end + 1 < end && PRN_STANDALONE_REASON_LEADS.has(key(parts[time.end])) &&
              !durationNominalAt(parts, time.end) &&
              (relationHasSemanticClass(actionArgumentRelation(key(parts[time.end])), "purpose") ||
               resolveSymptomDefinition(canonicalTokenRange(parts, time.end + 1, end),
                 options?.prnReasonMap, options?.symptomMap) ||
               countedProcedureObject(parts, argumentStart, index, options))) {
            end = time.end;
            break;
          }
          const extent = time && time.end < end && indicatedRepeatTimeEnd(parts, time.end);
          if (extent && extent < end) {
            end = extent;
            break;
          }
        }
        // A measured Activity and any explicit indication beside it
        // are separate adjuncts. Neither can extend the direct Object.
        if ((index > argumentStart || dependentRepeat) && prefix?.polarity !== AdvicePolarity.Negate) {
          const context = { tokens: parts, options, limit: end };
          const offset = eventOffsetQuantityAt(context, index);
          const event = offset && semanticActivityWindowAt(context, offset.next, true);
          if (offset && offset.next + 1 < end) {
            const relation = actionArgumentRelation(key(parts[offset.next]));
            const stop = relation === AdviceRelation.Before || relation === AdviceRelation.After
              ? measuredActionEventEnd(parts, offset.next + 1, relation) : undefined;
            if (stop && stop <= end && (delimitedRepeatIndication(parts, stop) || bare &&
                (isExplicitPrnClauseLead(parts, stop) || repeatPurposeAt(parts, stop)))) {
              end = stop;
              break;
            }
          }
          if (offset && event) {
            const next = offset.next + event.tokens.length;
            const indicated = delimitedRepeatIndication(parts, next) || next < end &&
              (repeatPurposeAt(parts, next) || !PRN_STANDALONE_REASON_LEADS.has(key(parts[next])) &&
                isExplicitPrnClauseLead(parts, next));
            const lead = repeatNeed !== undefined && repeatNeed < index ? repeatNeed :
              next === end && !bare || indicated ? index : undefined;
            if (lead !== undefined && !(options?.instructionConceptMap && (
                resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, offset.next), options) ||
                lead < index && resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, index), options)))) {
              end = lead;
              break;
            }
          }
        }
        const relation = resolveActionRelationSurface(lower, ["temporal"]);
        if (relation === AdviceRelation.After || relation === AdviceRelation.In) {
          const duration = clinicalDurationAt({ tokens: parts, options, limit: end }, index + 1, true);
          if (duration && duration.maximum === undefined && !duration.comparator) {
            if (repeatNeed !== undefined && repeatNeed < index &&
                !(options?.instructionConceptMap && resolveMedicationInstructionConcept(
                  canonicalTokenRange(parts, argumentStart, index), options))) {
              end = repeatNeed;
              break;
            }
            if (delimitedRepeatIndication(parts, duration.end)) {
              end = duration.end;
              break;
            }
            repeatIntervalEnd = duration.end;
          }
        }
      }
      if (definition.argumentParser === "container-activity" && index > argumentStart &&
          key(parts[index]) === "," && index + 1 < end && !actionArgumentRelation(key(parts[index + 1]))) {
        const next = relationIndex(parts, index + 1, end, options);
        // A bare unknown nominal can still name a container. Only a
        // separate predicate with its own locative closes the valence.
        if (next > index + 1 && next + 1 < end &&
            relationHasSemanticClass(actionArgumentRelation(key(parts[next])), "locative")) {
          const nominal = argumentFromParts(parts, index + 1, next, sourceText, undefined, options);
          if (nominal?.role === AdviceArgumentRole.Container || nominal?.role === AdviceArgumentRole.Manner) continue;
          const left = containerNominals(parts, argumentStart, index, sourceText, 0, options);
          if (left.some(argument => (argument.conceptId || argument.coding?.code) &&
              (argument.role === AdviceArgumentRole.Container || argument.role === AdviceArgumentRole.Manner))) {
            end = index;
            break;
          }
        }
      }
      // A complete standalone measured instruction has no exterior recipient.
      // Leave its entire selected Site and cadence to their original lexical
      // receivers. In an open sequence another position may own the reading.
      if (start === 0 && (end === parts.length || end + 1 === parts.length && parts[end].original === ".") &&
          primaryAmount?.unit && index === primaryAmount.end && !prefix?.polarity && !prefix?.modality &&
          !NON_OCULAR_DOSE_UNITS.has(primaryAmount.unit)) {
        const site = getPrimarySiteMeaningCandidate(parts[index]);
        if (site?.route && OCULAR_ROUTE_CODES.has(site.route)) {
          const methodRoute = definition.methodRouteOverride ?? definition.verbRouteHint;
          const form = options?.context?.dosageForm?.trim().toLowerCase().replace(/\s+/g, " ");
          const contextRoute = inferRouteFromContext(options?.context ?? undefined) ?? (form ? productRouteHint(form) : undefined);
          const siteEnd = siteAbbreviationEnd(parts, index, end);
          if ((!methodRoute || OCULAR_ROUTE_CODES.has(methodRoute)) && (!contextRoute || OCULAR_ROUTE_CODES.has(contextRoute)) &&
              siteEnd < end && closedCadenceNominalEnd({ tokens: parts, options, limit: end }, siteEnd) === end &&
              !completeConcept(index, siteEnd) && (!options?.siteCodeMap ||
                !lookupBodySiteDefinition(options.siteCodeMap, normalizeBodySiteKey(sourceFor(parts, index, siteEnd, sourceText))))) {
            end = index;
            break;
          }
        }
      }
      // The registered day noun is a separate signed Calendar adjunct,
      // not an open Object of this measured administration.
      if (primary && primaryAmount?.unit && index >= primaryAmount.end && activityDayStarts?.has(index) &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
        end = index;
        break;
      }
      // The native Calendar owns a terminal exclusion. The wider lexical
      // frame must not hide the completed local Course from that receiver.
      if (!measuredTimeBeforeEllipsis && primaryAmount?.unit && localCourseCut?.end === index &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          CALENDAR_EXCLUSION_TOKENS.has(key(parts[index]))) {
        const weekday = weekdayNominalPrefixAt({ tokens: parts, options, limit: end }, index + 1);
        if (weekday?.end === end && !weekday.alternative && !weekday.pendingMember)
          measuredTimeBeforeEllipsis = closedMeasuredTimePrefix(index, localCourseCut.start);
      }
      // A coordinated weekday exclusion is a calendar daughter of the
      // preceding Time. Its lead must not become part of a provisional
      // Object or Time argument of the administration itself.
      if (primary && index > argumentStart && index + 3 < end &&
          (CALENDAR_EXCLUSION_TOKENS.has(key(parts[index])) || calendarCue?.test(parts[index].original))) {
        // A measured clock list can close before its weekday. Leave
        // that Calendar and the exclusion on their own chart daughters.
        if (!wholeNominal && primaryAmount?.unit && primaryAmount.end < index &&
            !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
            CLOCK_LEAD_TOKENS.has(key(parts[primaryAmount.end]))) {
          const clocks = referenceClocksAt(parts, primaryAmount.end, sourceText, 0, options);
          const day = clocks && !clocks.alternative && clocks.end < index &&
            weekdayNominalAt({ tokens: parts, options, limit: index }, clocks.end);
          if (day && !day.alternative && day.end === index) {
            end = clocks.end;
            break;
          }
        }
        if ((eventTimingExpressionAt(parts, index - 1)?.length === 1 ||
            parseClockAt(parts, index - 1, index)?.tokens.length === 1) &&
            coordinatedWeekdayTimeAt({ tokens: parts, options, limit: end }, index + 1, parts[end - 1].sourceEnd) !== undefined) {
          end = index;
          break;
        }
      }
      if (withoutActivityRegimenTail(parts, start, actionStart, argumentStart, index, definition, options)) {
        end = index;
        break;
      }
      // A registered alternative cue can be a separate condition-marker daughter.
      // Dedicated withholding heads close here. A negative administration keeps
      // its complete nominal and may also offer the shorter target below.
      const alternative = withholdingAlternative?.exec(" " + sourceText.slice(parts[index].sourceStart));
      if (alternative && alternative.index <= 1 &&
          parts[index].sourceStart + alternative.index + alternative[0].length - 1 >= parts[index].sourceEnd) {
        if (definition.argumentParserConfig?.medicationConditionEffect === "withhold") {
          end = index;
          break;
        }
        (negativeAlternativeStarts ??= []).push(index);
      }
      // A negative locative selects a separate Site. It cannot donate
      // its governor to the preceding affirmative application.
      if (index > argumentStart && (definition.applicationVerb || primaryAmount?.unit) &&
          prefix?.polarity !== AdvicePolarity.Negate &&
          (LIST_SEPARATORS.has(key(parts[index - 1])) ||
            coordinationConnectorKind(key(parts[index - 1])) === "conjunction") &&
          negativeLocativeAt(parts, index)) {
        end = index - 1;
        break;
      }
      // A registered phase operator after a coordinator closes the withholding
      // head. Its Amount and timing remain independent chart daughters.
      if (index > argumentStart &&
          (definition.semanticClass === "stop" || definition.argumentParserConfig?.medicationConditionEffect === "withhold") &&
          (ACTION_COORDINATION_CONNECTORS.has(key(parts[index - 1])) || LIST_SEPARATORS.has(key(parts[index - 1]))) &&
          phaseAdjustmentAt(parts, index, end)) {
        end = index;
        break;
      }
      // A Clock list or course closes before a coordinated measured
      // temporal adjunct. Neither Time can become an Object of
      // the administration, even when a course follows the second.
      if (primaryAmount?.unit && primaryAmount.end < index && prefix?.polarity !== AdvicePolarity.Negate &&
          (coordinationConnectorKind(key(parts[index])) === "conjunction" || LIST_SEPARATORS.has(key(parts[index])))) {
        const temporalContext = { tokens: parts, options, limit: end };
        if (!checkedSiteBoundary && !prefix?.modality &&
            coordinationConnectorKind(key(parts[index])) === "conjunction") measuredSiteCoordinator = index;
        // In the opposite order, a complete measured Activity precedes
        // the clock. The following Time belongs to its own conjunct.
        if (CLOCK_LEAD_TOKENS.has(key(parts[index + 1])) && referenceClocksAt(parts, index + 1, sourceText, 0, options)) {
          const offset = eventOffsetQuantityAt(temporalContext, primaryAmount.end);
          const relation = offset && resolveActionRelationSurface(key(parts[offset.next]));
          const event = offset && (relation === AdviceRelation.Before || relation === AdviceRelation.After)
            ? activityEventNominalAt(temporalContext, offset.next + 1) : undefined;
          if (event?.activity && event.end === index) {
            end = primaryAmount.end;
            break;
          }
        }
        const measure = eventOffsetQuantityAt(temporalContext, index + 1);
        const relation = measure && resolveActionRelationSurface(key(parts[measure.next]));
        if (measure && (relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
            (parseClockAt(parts, measure.next + 1, end) ||
              activityEventNominalAt(temporalContext, measure.next + 1)?.activity) &&
            (CLOCK_LEAD_TOKENS.has(key(parts[primaryAmount.end])) &&
              referenceClocksAt(parts, primaryAmount.end, sourceText, 0, options)?.extent === index ||
             DURATION_LEAD_TOKENS.has(key(parts[primaryAmount.end])) &&
              durationNominalAt(parts, primaryAmount.end, index)?.span.end === index)) {
          end = primaryAmount.end;
          break;
        }
      }
      // A second measured recipient can put its Amount before or after the
      // anatomical nominal. Close the first selected valence at the actual
      // coordinator. Leave the right Site and Amount as native daughters.
      if (measuredSiteCoordinator !== undefined && index > measuredSiteCoordinator) {
        const at = measuredSiteCoordinator, next = medicationAmountAt({ tokens: parts, options, limit: end }, index);
        if (next?.unit && next.unit === primaryAmount?.unit) {
          measuredSiteCoordinator = undefined;
          const first = at + 1;
          const side = index === first + 1 && unilateralBodySiteComplement(key(parts[first]));
          const right = index > first && !side
            ? argumentFromParts(parts, first, index, sourceText, undefined, options) : undefined;
          if (index === first || side || right && right.role === AdviceArgumentRole.Site && (right.coding?.code || right.conceptId)) {
            checkedSiteBoundary = true;
            const local = buildActionFrame(parts, start, at, argumentStart, sourceText, 0, 0,
              options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
            const args = local?.frame.args;
            if (args?.length === 2) {
              const site = args[0].role === AdviceArgumentRole.Amount ? args[1] :
                args[1].role === AdviceArgumentRole.Amount ? args[0] : undefined;
              if (site?.role === AdviceArgumentRole.Site && (site.conceptId || site.coding?.code) &&
                  site.span?.end === parts[at - 1].sourceEnd) {
                completedValence = local;
                end = at;
                break;
              }
            }
          }
        }
      }
      // The same measured-dose coordination used by the chart closes a
      // complete temporal complement before its independent Amount. Whole
      // selected nominals and unresolved Activity wording keep their extent.
      if (primaryAmount?.unit && activityRelationStart !== undefined &&
          prefix?.polarity !== AdvicePolarity.Negate && !prefix?.modality) {
        // A governed Clock ends at its own meridiem or clock unit.
        // The following coordinated Amount starts a separate member.
        if (activityRelationStart === primaryAmount.end && index > activityRelationStart + 1 &&
            (LIST_SEPARATORS.has(key(parts[index])) || coordinationConnectorKind(key(parts[index])) === "conjunction")) {
          const relation = actionArgumentRelation(key(parts[activityRelationStart]));
          const clock = (relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
            parseClockAt(parts, activityRelationStart + 1, index);
          if (clock && activityRelationStart + 1 + clock.tokens.length === index &&
              medicationAmountAt({ tokens: parts, options, limit: end }, index + 1)?.unit) {
            end = index;
            break;
          }
        }
        const addition = additionalDoseCoordinationAt(parts, index, end, options);
        if (addition && addition.boundaryStart > activityRelationStart + 1) {
          const relation = actionArgumentRelation(key(parts[activityRelationStart]));
          const nominalStart = activityRelationStart + 1, nominalEnd = addition.boundaryStart;
          const temporal = relationHasGrammarFeature(relation, "timeComplement") &&
            (timeArgumentFromParts(parts, nominalStart, nominalEnd, sourceText, true, options, true, relation) ??
              knownTemporalActivity(parts, nominalStart, nominalEnd, sourceText, options) ??
              knownMealState(parts, nominalStart, nominalEnd, sourceText, options));
          if (temporal) {
            end = addition.boundaryStart;
            break;
          }
        }
      }
      // An authored punctuation separator leaves a complete temporal daughter
      // outside the preceding affirmative Action; a conjunction can still
      // coordinate that Action's own Time arguments. Whole registered nominals
      // and negative directives retain their existing complement scope.
      const separated = index > argumentStart && prefix?.polarity !== AdvicePolarity.Negate &&
        isPunctuation(key(parts[index - 1])) && LIST_SEPARATORS.has(key(parts[index - 1]));
      // The punctuation after a complete procedural head separates it
      // from a subsequent explicit PRN. It cannot take that PRN as Object.
      if (separated && index - 1 === argumentStart && definition.procedural && !prefix?.modality &&
          isExplicitPrnClauseLead(parts, index) && !PRN_STANDALONE_REASON_LEADS.has(key(parts[index]))) {
        end = index - 1;
        break;
      }
      const detachedTime = separated && detachedTimeAt(parts, index, end, sourceText, options);
      // A direct onset and a measured offset are also complete Times.
      // Keep both the WITHOUT object and that Time outside a provisional
      // Action span when the Amount immediately precedes the modifier.
      const negativeObject = separated && primaryAmount?.unit && accompanimentRelationStart !== undefined &&
        index > accompanimentRelationStart + 2 &&
        actionArgumentRelation(key(parts[accompanimentRelationStart])) === AdviceRelation.Without &&
        !resolveMedicationInstructionConcept(canonicalTokenRange(parts, accompanimentRelationStart + 1, end), options) &&
        !resolveMedicationInstructionConcept(sourceFor(parts, accompanimentRelationStart + 1, end, sourceText), options);
      if (detachedTime || negativeObject && (EVENT_TIMING_TOKENS[key(parts[index])] === EventTiming.Immediate ||
          preparedOffsetAt(parts, accompanimentRelationStart! + 1, index, end, sourceText, options))) {
        end = negativeObject && accompanimentRelationStart === primaryAmount!.end ? primaryAmount!.end : index - 1;
        break;
      }
      // A complete positive Action can close on its own governed nominal
      // before an independent measured Event, in either quantity order.
      if (primaryAmount?.unit && accompanimentRelationStart !== undefined &&
          index > accompanimentRelationStart + 1 && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          completeMeasuredTimeAt(parts, index, end, sourceText, options) &&
          registeredArgumentEnd(parts, index, end, sourceText, options) === index &&
          registeredArgumentEnd(parts, accompanimentRelationStart + 1, end, sourceText, options, undefined, index) <= index) {
        const local = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
          options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
        if (local) {
          const from = parts[accompanimentRelationStart + 1].sourceStart, through = parts[index - 1].sourceEnd;
          for (const arg of local.frame.args) {
            if (arg.relation !== AdviceRelation.With || arg.span?.start !== from || arg.span.end !== through ||
                (arg.role !== AdviceArgumentRole.Substance && arg.role !== AdviceArgumentRole.Material && arg.role !== AdviceArgumentRole.Object))
              continue;
            completedValence = local;
            end = index;
            break;
          }
          if (completedValence === local) break;
        }
      }
      // Keep the complete nominal alongside a shorter accompaniment
      // before an independently timed Amount. The same lexical head
      // supplies its Amount and preceding Time to both readings.
      if (!measuredAccompaniment && primaryAmount?.unit && accompanimentRelationStart !== undefined &&
          EVERY_INTERVAL_TOKENS.has(key(parts[primaryAmount.end])) &&
          accompanimentRelationStart > primaryAmount.end && index > accompanimentRelationStart + 1 &&
          actionArgumentRelation(key(parts[accompanimentRelationStart])) === AdviceRelation.With &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
        const joined = coordinationConnectorKind(key(parts[index])) === "conjunction" || LIST_SEPARATORS.has(key(parts[index]));
        const right = medicationAmountAt({ tokens: parts, options, limit: end }, joined ? index + 1 : index);
        if (right?.unit && right.end + 1 < end && EVERY_INTERVAL_TOKENS.has(key(parts[right.end])) &&
            recurringEventTime(parts, primaryAmount.end, accompanimentRelationStart, sourceText, 0, options))
          measuredAccompaniment = { start: accompanimentRelationStart + 1, end: index, amount: joined ? index + 1 : index };
      }
      // A selected Time, optionally followed by its own Course, can
      // complete a measured member before the next actual Amount.
      // Preserve both lexical alternatives, leaving the Course relation
      // and possible Method inheritance to native chart composition.
      if (!measuredTimeBeforeEllipsis && !reachedMeasuredMemberBoundary && primaryAmount?.unit &&
          index > primaryAmount.end && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
        if (DURATION_LEAD_TOKENS.has(key(parts[index]))) {
          const course = durationNominalAt(parts, index, end);
          const duration = course?.synsem.valence.temporal?.durations?.[0];
          const courseEnd = duration?.kind === "duration" && duration.introducer
            ? partIndexAfterAbsoluteSourceEnd(parts, duration.sourceRange.end, 0, index) : undefined;
          if (courseEnd !== undefined) {
            localCourseCut = { start: index, end: courseEnd };
            if (sharedClockMember && index > sharedClockMember.amountEnd) sharedCourseSelected = true;
          }
        } else {
          const connective = coordinationConnectorKind(key(parts[index]));
          const next = (connective === "conjunction" || connective === "disjunction")
            ? medicationAmountAt({ tokens: parts, options, limit: end }, index + 1) : undefined;
          if (next?.unit === primaryAmount.unit && next.end < end && !heads[index + 1]) {
            // A later peer cannot prove this earlier member's own boundary.
            // Retain the wider native alternatives without rescanning the prefix.
            if (localCourseCut?.end === index && connective === "conjunction") {
              reachedMeasuredMemberBoundary = true;
              measuredTimeBeforeEllipsis = closedMeasuredTimePrefix(index, localCourseCut.start, false, localCourseCut);
            } else {
              if (!sharedClockMember && connective === "conjunction")
                sharedClockMember = { stop: index, amountEnd: next.end };
              if (!checkedPositionedCalendarBoundary &&
                  weekdayNominalAt({ tokens: parts, options, limit: index }, index - 1)?.end === index) {
                // Only the first independently selected Calendar/Amount
                // boundary can witness the original head's local extent.
                checkedPositionedCalendarBoundary = true;
                const local = closedMeasuredTimePrefix(index, index);
                const calendar = local?.frame.args.find(arg =>
                  arg.role === AdviceArgumentRole.Time && arg.span?.end === parts[index - 1].sourceEnd);
                if (local && calendar?.span && local.frame.args.some(isClockTimeArgument)) {
                  const first = partIndexForAbsoluteSourceStart(parts, calendar.span.start, 0);
                  const selected = first === undefined ? undefined :
                    weekdayNominalAt({ tokens: parts, options, limit: index }, first);
                  if (selected?.end === index && !selected.alternative) positionedCalendarMember = local;
                }
              }
            }
          }
        }
      }
      // A complete first measured prefix can precede either a separately
      // selected Amount/Clock or an unresolved elapsed note. The right's
      // actual quantity role determines which independent port is possible.
      if (primaryAmount?.unit && index > primaryAmount.end && index + 1 < end &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
        const marker = key(parts[index]);
        const context = { tokens: parts, options, limit: end };
        let selectedPoint = false;
        if (COMPACT_LIST_SEPARATORS.has(marker)) {
          // The compact separator also belongs to clock lists and numeric
          // fractions. Only a separately measured and fully timed daughter
          // can establish an independent Action boundary here.
          const lead = primaryAmount.end, first = lead + 1;
          const clock = CLOCK_LEAD_TOKENS.has(key(parts[lead])) && parseClockAt(parts, first, index);
          if (clock && first + clock.tokens.length === index) {
            const next = medicationAmountAt(context, index + 1);
            selectedPoint = !!next && next.unit === primaryAmount.unit &&
              governedTimeOperand(parts, next.end, end, sourceText, options)?.end === end;
          }
        }
        if (!selectedPoint && CONNECTORS.has(marker)) {
          firstUnresolvedPoint ??= unresolvedGovernedClockPoint(context, primaryAmount.end, sourceText) ?? false;
          selectedPoint = clockSeparatedMeasuredTimeStart(context, index, primaryAmount.end,
            firstUnresolvedPoint || undefined) !== undefined;
        }
        // A genuine shifted Clock can fill the other arm of OR: its
        // Duration is not an Object of the measured Action to its left.
        const alternative = coordinationConnectorKind(marker) === "disjunction" && !wholeNominal &&
          registeredArgumentEnd(parts, primaryAmount.end + 1, end, sourceText, options, undefined, index) <= index;
        if (!selectedPoint && (!definition.argumentParser || definition.argumentParser === "default") &&
            (timedQuantitySeparator(marker) || alternative)) {
          const elapsed = clinicalDurationAt(context, index + 1, true);
          if (elapsed && !medicationAmountAt(context, index + 1) &&
              (elapsedQualifierClockEnd(context, elapsed.end) !== undefined ||
               !alternative && RELATIVE_INTERVAL_TRAILING_RELATIONS.get(key(parts[elapsed.end])) === AdviceRelation.After &&
               durationNominalAt(parts, elapsed.end + 1, end)?.synsem.valence.temporal?.durations?.[0]?.relation === AdviceRelation.For)) {
            const prior = durationNominalAt(parts, primaryAmount.end, index);
            if (prior?.span.end === index && prior.synsem.valence.temporal?.durations?.[0]?.relation === AdviceRelation.For) {
              // Keep the original treatment Course on its schedule port.
              end = primaryAmount.end;
              break;
            }
            const timeStart = primaryAmount.end, at = timeStart + Number(CLOCK_LEAD_TOKENS.has(key(parts[timeStart])));
            const clock = parseClockAt(parts, at, index);
            selectedPoint = !!clock && at + clock.tokens.length === index;
          }
        }
        if (selectedPoint && closedMeasuredTimePrefix(index, index)) {
          end = index;
          break;
        }
      }
      // The two sides already contain measured Amounts and actual registered
      // Event/Clock daughters. A delimiter cannot let an opaque Object consume
      // the next Amount. The ordinary chart still chooses the local Time links.
      if (!checkedMeasuredTimeBoundary && primaryAmount?.unit && index > primaryAmount.end + 1 && index + 1 < end &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          (coordinationConnectorKind(key(parts[index])) === "conjunction" ||
           isPunctuation(key(parts[index])) && LIST_SEPARATORS.has(key(parts[index])))) {
        const punctuated = isPunctuation(key(parts[index])) && LIST_SEPARATORS.has(key(parts[index]));
        const nextStart = index + (punctuated &&
          coordinationConnectorKind(key(parts[index + 1])) === "conjunction" ? 2 : 1);
        const next = nextStart < end ? medicationAmountAt({ tokens: parts, options, limit: end }, nextStart) : undefined;
        const lead = primaryAmount.end, leftRelation = actionArgumentRelation(key(parts[lead]));
        const right = next?.end ?? end, rightRelation = actionArgumentRelation(key(parts[right]));
        // A whole primary can repeat its selected Manner on independently
        // measured, timed conjuncts. Retain the wider nominal reading. An
        // exterior governor needs its own scope proof before the shorter
        // Action can expose a headless second dose.
        if (start === 0 && !prefix && (end === parts.length ||
            end + 1 === parts.length && isPunctuation(key(parts[end]))) &&
            !measuredTimeBeforeEllipsis && next?.unit === primaryAmount.unit && !punctuated &&
            !wholeNominal && definition.methodBoundMannerConcepts?.length) {
          const positionedManner = (first: number, stop: number) => {
            const max = Math.min(stop - 1, first + medicationInstructionConceptSpanLimit(key(parts[first]), options));
            for (let at = first + 1; at <= max; at++) {
              if (governedTimeOperand(parts, at, end, sourceText, options)?.end !== stop) continue;
              const manner = terminalMannerArgument(parts, first, at, sourceText, 0, options, true);
              if (manner?.argument.conceptId && definition.methodBoundMannerConcepts!.indexOf(manner.argument.conceptId) >= 0)
                return manner.argument;
            }
          };
          const manner = positionedManner(lead, index);
          if (manner && positionedManner(right, end)?.conceptId === manner.conceptId) {
            // A configured nominal anywhere inside this equation can select
            // an operand of its own, even when it begins inside the first
            // Time or the second unit. Leave those competing readings alone.
            let supplied = false;
            if (options?.instructionConceptMap) for (let part = start; part < end; part++) {
              if (registeredArgumentEnd(parts, part, end, sourceText, options) === part) continue;
              supplied = true;
              break;
            }
            if (!supplied) measuredTimeBeforeEllipsis = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
              options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
          }
        }
        // A bare scalar with its own governed Time can supply an
        // independent dose daughter. Publish the closed left Action alongside
        // the wider nominal; the native chart decides attachment and units.
        if (!next && nextStart < end) {
          if (atomicMeasuredTimeEnd === undefined)
            atomicMeasuredTimeEnd = governedTimeOperand(parts, lead, end, sourceText, options)?.end ?? false;
          if (atomicMeasuredTimeEnd === index) {
            coordinatedTimeEnd = index;
            if (governedScalarTime(parts, nextStart, end, sourceText, options) === "timed-amount") {
              const left = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
                options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
              const args = left?.frame.args;
              if (args?.length === 2 && args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity?.unit) &&
                  args.some(a => a.role === AdviceArgumentRole.Time && a.span?.end === parts[index - 1].sourceEnd))
                measuredTimeBeforeEllipsis = left;
            }
          }
        }
        // Each measured Amount has its own complete registered Calendar
        // complement. An opaque nominal of the first Method cannot claim the
        // next Amount. The remaining-day value still resolves only in U.
        if (next?.unit === primaryAmount.unit && right < end &&
            definitionCanRepresentPrimaryAdministration(definition) &&
            closedWeekdayAdjunct({ tokens: parts, options }, lead, index) &&
            (closedWeekdayAdjunct({ tokens: parts, options }, right, end) ||
              governedWeekdayComplementEnd(parts, right, end) === end) &&
            registeredArgumentEnd(parts, lead + Number(relationHasGrammarFeature(leftRelation, "timeComplement")),
              end, sourceText, options) <= index) {
          end = index;
          break;
        }
        if (next?.unit === primaryAmount.unit && EVERY_INTERVAL_TOKENS.has(key(parts[lead])) &&
            EVERY_INTERVAL_TOKENS.has(key(parts[right]))) {
          const refinedRecurring = (start: number, limit: number) => {
            const cadence = recurringEventAt(parts, start, limit, sourceText, 0, options);
            const position = cadence?.end;
            if (position === undefined || position + 1 >= limit) return;
            const relation = actionArgumentRelation(key(parts[position]));
            if (!relationHasGrammarFeature(relation, "timeComplement")) return;
            let first = position + 1;
            while (first < limit && EVENT_ARTICLE_TOKENS.has(key(parts[first]))) first++;
            const event = eventTimingExpressionAt(parts, first);
            const stop = event && first + event.length;
            if (stop === undefined || stop > limit ||
                registeredArgumentEnd(parts, position + 1, limit, sourceText, options) > stop ||
                timeArgumentFromParts(parts, position + 1, stop, sourceText, true, options, true, relation)?.role !== AdviceArgumentRole.Time) return;
            return stop;
          };
          const prior = refinedRecurring(lead, index), successor = refinedRecurring(right, end);
          if (prior === index && successor !== undefined &&
              (successor === end || clinicalDurationAt({ tokens: parts, options }, successor) ||
               cadenceBoundaryNominalAt({ tokens: parts, options }, successor))) {
            // Both Amounts already select a complete local recurrence and
            // Event. A shared final Course is not an Object of either.
            end = index;
            break;
          }
        }
        if (next?.unit === primaryAmount.unit && right + 1 < end &&
            (relationHasGrammarFeature(leftRelation, "timeComplement") || CLOCK_LEAD_TOKENS.has(key(parts[lead]))) &&
            (relationHasGrammarFeature(rightRelation, "timeComplement") || CLOCK_LEAD_TOKENS.has(key(parts[right]))) &&
            registeredArgumentEnd(parts, lead + 1, end, sourceText, options) <= index) {
          const localClock = parseClockAt(parts, right + 1, end);
          const localEvent = localClock ? undefined : eventTimingExpressionAt(parts, right + 1);
          if (localClock || localEvent) {
            // An unproved first measured boundary cannot serve as evidence
            // for reopening this same Action at a later amount.
            checkedMeasuredTimeBoundary = true;
            const selectedTimes = (start: number, stop: number, relation: AdviceRelation | undefined) => {
              const members = argumentCoordinationMembers(parts, start, stop);
              return members.length > 0 && members[members.length - 1].end === stop &&
                members.every(member => {
                  const local = actionArgumentRelation(key(parts[member.start]));
                  const own = relationHasGrammarFeature(local, "timeComplement") ||
                    CLOCK_LEAD_TOKENS.has(key(parts[member.start]));
                  return timeArgumentFromParts(parts, member.start + Number(own), member.end, sourceText,
                    true, options, true, own ? local : relation)?.role === AdviceArgumentRole.Time;
                });
            };
            // Only closed temporal operands prove this split. A following
            // predicate or open nominal still belongs to the scope grammar.
            const localEnd = right + 1 + (localClock?.tokens.length ?? localEvent!.length);
            const qualifier = localEnd > right + 1 && localEnd < end &&
              (cadenceBoundaryNominalAt({ tokens: parts, options }, localEnd) ||
               clinicalDurationAt({ tokens: parts, options }, localEnd));
            // The final Time is lexically closed before a registered cadence
            // or Course. It need not consume that group's common qualifier.
            const firstClock = localClock && parseClockAt(parts, lead + 1, index);
            // Two exact registered Clock daughters already prove this
            // boundary. The ensuing Course has its own lexical operation.
            const exactClockPair = firstClock && lead + 1 + firstClock.tokens.length === index &&
              registeredArgumentEnd(parts, right + 1, end, sourceText, options, AdviceArgumentRole.Time) <= localEnd;
            // Any two locally closed registered Time daughters establish
            // this same boundary. A daypart is not an opaque Object around
            // the next measured Amount merely because no Course follows it.
            const closedTimePair = localEnd === end &&
              governedTimeOperand(parts, lead, index, sourceText, options)?.end === index &&
              governedTimeOperand(parts, right, end, sourceText, options)?.end === end;
            if (selectedTimes(lead + 1, index, leftRelation) &&
                ((qualifier || exactClockPair || closedTimePair) && selectedTimes(right + 1, localEnd, rightRelation) ||
                  punctuated && selectedTimes(right + 1, end, rightRelation))) {
              end = index;
              break;
            }
          }
        }
      }
      // The actual amounts each select a local complement. Keep the coordinator
      // outside both governors, even when the second Method is omitted.
      if (primaryAmount?.unit && (accompanimentRelationStart !== undefined || activityRelationStart !== undefined) &&
          index > primaryAmount.end + 1 && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          coordinationConnectorKind(key(parts[index])) === "conjunction") {
        const last = Math.max(accompanimentRelationStart ?? -1, activityRelationStart ?? -1);
        const amount = medicationAmountAt({ tokens: parts, options, limit: end }, index + 1);
        if (amount?.unit === primaryAmount.unit && amount.end + 1 < end &&
            last >= primaryAmount.end && last + 1 < index) {
          const left = actionArgumentRelation(key(parts[last])), right = actionArgumentRelation(key(parts[amount.end]));
          if ((left === AdviceRelation.With || relationHasGrammarFeature(left, "timeComplement")) &&
              (right === AdviceRelation.With || relationHasGrammarFeature(right, "timeComplement")) &&
              !resolveMedicationInstructionConcept(canonicalTokenRange(parts, last + 1, amount.end), options) &&
              registeredArgumentEnd(parts, last + 1, end, sourceText, options) <= index &&
              registeredArgumentEnd(parts, index + 1, end, sourceText, options) === index + 1) {
            end = index;
            break;
          }
        }
      }
      // A timed application with a Site or a self-contained routed Method
      // is complete before the next conjunct selects its own Amount.
      if (index > argumentStart + 1 && index + 1 < end &&
          coordinationConnectorKind(key(parts[index])) !== "unknown") {
        const startsMeasuredSite = !checkedMeasuredSiteBoundary && primaryAmount?.unit &&
          primaryAmount.end < index && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          (hasSiteMeaningCandidate(parts[primaryAmount.end]) || activityRelationStart !== undefined &&
            activityRelationStart >= primaryAmount.end);
        const next = (undosed && definition.applicationVerb || startsMeasuredSite)
          ? medicationAmountAt({ tokens: parts, options, limit: end }, index + 1) : undefined;
        if (next?.unit && !eventOffsetQuantityAt({ tokens: parts, options, limit: next.end }, index + 1) &&
            !(options?.instructionConceptMap && activityRelationStart !== undefined &&
              registeredArgumentEnd(parts, activityRelationStart + 1, end, sourceText, options) > index)) {
          if (startsMeasuredSite) checkedMeasuredSiteBoundary = true;
          const completed = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
            options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
          const args = completed?.frame.args;
          let typedSite = false, endsWithTime = false, timeOnly = true, amountCount = 0, ownsAmount = false;
          let firstTime: number | undefined;
          if (args) for (const argument of args) {
            if (argument.role === AdviceArgumentRole.Site && (argument.conceptId || argument.coding?.code)) typedSite = true;
            if (argument.role === AdviceArgumentRole.Time) {
              if (argument.span && firstTime === undefined) firstTime = argument.span.start;
              if (argument.span?.end === parts[index - 1].sourceEnd) endsWithTime = true;
            } else {
              timeOnly = false;
              if (argument.role === AdviceArgumentRole.Amount) {
                amountCount++;
                if (primaryAmount && argument.span?.end === parts[primaryAmount.end - 1].sourceEnd) ownsAmount = true;
              }
            }
          }
          const timedProduct = undosed && definition.methodRouteOverride && args?.length && timeOnly &&
            completed?.frame.span.end === parts[index - 1].sourceEnd;
          const routeEnd = !typedSite && firstTime !== undefined && startsMeasuredSite && primaryAmount
            ? routeEndAt?.(primaryAmount.end, false) : undefined;
          const localRoute = routeEnd !== undefined && routeEnd < index && parts[routeEnd].sourceStart === firstTime;
          const selectedSite = (typedSite || localRoute) && endsWithTime && (undosed && amountCount === 0 ||
            startsMeasuredSite && amountCount === 1 && ownsAmount);
          if (timedProduct || selectedSite) {
            completedValence = completed;
            end = index;
            break;
          }
        }
      }
      // A complete procedural Site closes before an independently measured
      // administration. Keep the actual coordinator for chart composition;
      // registered whole nominals and negative/modal targets keep their scope.
      const separateAmount = index > argumentStart + 1 && definition.procedural &&
          definition.argumentParser === "site-relation" && prefix?.polarity !== AdvicePolarity.Negate &&
          !prefix?.modality &&
          (coordinationConnectorKind(key(parts[index - 1])) === "conjunction" ||
            isPunctuation(key(parts[index - 1])) && LIST_SEPARATORS.has(key(parts[index - 1])))
        ? medicationAmountAt({ tokens: parts, options, limit: end }, index) : undefined;
      if (separateAmount?.unit) {
        const site = argumentFromParts(parts, argumentStart, index - 1, sourceText, undefined, options);
        if (site?.role === AdviceArgumentRole.Site && (site.coding?.code || site.conceptId)) {
          end = index - 1;
          break;
        }
      }
      const nextHead = heads[index];
      // An Until result can select a finite ability predicate. Its actual
      // prefixed head lacks an independent directive boundary; internal bare
      // aliases keep the same argument extent and remain separate chart heads.
      const resultHead = activityRelationStart !== undefined &&
          actionArgumentRelation(key(parts[activityRelationStart])) === AdviceRelation.Until
        ? heads[activityRelationStart + 1] : undefined;
      const governedAbility = resultHead?.prefix &&
          (resultHead.prefix.modality === AdviceModality.Can ||
           resultHead.prefix.modality === AdviceModality.Could) &&
          nextHead?.actionStart === resultHead.actionStart &&
          actionDirectiveLicenseAt(parts, resultHead.actionStart) === false;
      // A temporal valence can select a coordinated nominal whose member also
      // has an imperative spelling. Only complete typed daughters grant it.
      const nominalMembers = nextHead && definition.argumentParser === "duration-activity" &&
          activityRelationStart !== undefined &&
          relationHasGrammarFeature(actionArgumentRelation(key(parts[activityRelationStart])), "timeComplement")
        ? argumentCoordinationMembers(parts, activityRelationStart + 1, end) : undefined;
      const governedList = nominalMembers?.some(member =>
          member.start === index && member.end === nextHead!.argumentStart)
        ? coordinatedTypedArgumentFromParts(parts, activityRelationStart! + 1, end,
            sourceText, options, nominalMembers) : undefined;
      // The same declared quantified Activity used by argument construction
      // owns its internal bare head spelling. This retains the current head's
      // complete nominal; the independent candidate remains in the outer list.
      const quantifiedActivityOwnsHead = nextHead && !nextHead.prefix && quantifiedActivity &&
        quantifiedActivity.start <= nextHead.start && nextHead.argumentStart <= quantifiedActivity.end;
      // A governed nominal keeps its extent; independent heads remain in the chart.
      // A Time joined to its licensed local Object can close this Action
      // before a separated bare head. Keep that head as a chart candidate
      // without cutting the reference at its provisional preposed modifier.
      const localTime = primary && nextHead?.prefix?.preposedModifier?.argument.role === AdviceArgumentRole.Time &&
        nextHead.actionStart === index + 1 && index > argumentStart &&
        parts[index - 1].sourceEnd === parts[index].sourceStart &&
        parts[index].sourceEnd < parts[nextHead.actionStart].sourceStart &&
        localInstructionObjectAt(parts, argumentStart, index, options);
      const competingHead = nextHead && nextHead.actionStart > actionStart && !governedAbility &&
        !localTime && !quantifiedActivityOwnsHead && governedList?.role !== AdviceArgumentRole.Substance;
      let materialModifier = false;
      const withMaterialStart = accompanimentRelationStart !== undefined &&
        actionArgumentRelation(key(parts[accompanimentRelationStart])) === AdviceRelation.With
        ? accompanimentRelationStart + 1 : undefined;
      const selectedMediumStart = mediumStart ?? withMaterialStart;
      if (competingHead && !nextHead.prefix && nextHead.match.definition.materialModifier &&
          selectedMediumStart !== undefined) {
        const order = getInstructionActionLocaleAdapter(inferMedicationLocale(parts[index].original)).materialQualifier;
        const after = order?.position === "after";
        const first = after ? index - 1 : index;
        const last = after ? nextHead.argumentStart : nextHead.argumentStart + 1;
        if (order && first >= selectedMediumStart && last <= end && (!after || parts[first].sourceEnd === parts[index].sourceStart)) {
          if (first === selectedMediumStart) {
            const noun = parts[after ? first : nextHead.argumentStart];
            const nominal = directNominalArgument(key(noun), noun.original, options) ??
              resolveAdviceNominalArgument(key(noun), noun.original);
            materialModifier = mediumStart === undefined
              ? !!modifiedMaterial(parts, first, last, sourceText, options)
              : nominal?.role === AdviceArgumentRole.Substance || nativeDeclaredMaterial(nominal);
          } else if (mediumStart !== undefined && coordinationConnectorKind(key(parts[first - 1])) === "disjunction") {
            materialModifier = coordinatedTypedArgumentFromParts(parts, mediumStart, last, sourceText, options)
              ?.role === AdviceArgumentRole.Substance;
          }
        }
      }
      // A determined accompaniment selects a nominal, not an imperative at
      // the adjective position. Retain the original lexical head elsewhere.
      if (competingHead && !nextHead.prefix && nextHead.match.definition.materialModifier &&
          accompanimentRelationStart === index - 2 &&
          INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[index - 1])) &&
          nextHead.argumentStart < end && parts[nextHead.argumentStart].kind === LexKind.Word &&
          !heads[nextHead.argumentStart] && !actionAtDirectiveBoundary(parts, nextHead.argumentStart) &&
          !hasEventTimingMeaning(parts[nextHead.argumentStart]) &&
          explicitDoseLexicalEnd(parts, nextHead.argumentStart, options, end) === undefined &&
          getInstructionActionLocaleAdapter(inferMedicationLocale(parts[index].original)).materialQualifier?.position === "before")
        materialModifier = true;
      // A selected instrument can own an attributive modifier with or
      // without a determiner. A transfer still requires the determiner
      // after a locative. Independent directive heads stay in the chart.
      if (competingHead && !nextHead.prefix && nextHead.argumentStart < end &&
          (definition.argumentParser === "theme-destination-amount" ||
           definition.argumentParserConfig?.directObjectDuration && accompanimentRelationStart !== undefined)) {
        const noun = parts[nextHead.argumentStart];
        const determined = index >= argumentStart + 2 && INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[index - 1]));
        if ((nextHead.match.definition.materialModifier || BODY_SITE_ATTRIBUTIVE_MODIFIERS.has(key(parts[index]))) &&
            (definition.argumentParser === "theme-destination-amount"
              ? determined && relationHasSemanticClass(actionArgumentRelation(key(parts[index - 2])), "locative")
              : accompanimentRelationStart === index - 1 || determined && accompanimentRelationStart === index - 2) &&
            noun.kind === LexKind.Word && !actionAtDirectiveBoundary(parts, nextHead.argumentStart) &&
            !heads[nextHead.argumentStart]) materialModifier = true;
        else if (index === argumentStart && definition.argumentParser === "theme-destination-amount") {
          const last = nextHead.argumentStart + 1;
          const label = canonicalTokenRange(parts, index, last);
          materialModifier = internalArgument(label, sourceFor(parts, index, last, sourceText), options)?.role ===
            AdviceArgumentRole.Substance;
        }
      }
      // Let the declared course or safety valence bind an adjacent nonfinite
      // Activity. A separate directive or measured command still starts a head.
      const directActivity = competingHead && !nextHead.prefix && index === argumentStart &&
        (definition.semanticClass === "course" || definition.safetyScopeTarget &&
          definition.argumentParser === "duration-activity" && !actionDirectiveLicenseAt(parts, index)) &&
        actionActivityForm(parts, index, nextHead.argumentStart,
          nextHead.match.definition, options) === "nonfinite" &&
        explicitDoseLexicalEnd(parts, nextHead.argumentStart, options, end) === undefined;
      // A Repeat selects a procedural noun before its Time. A
      // determiner or declared Activity also licenses a bare Object.
      // Preserve the separate verb when it takes a measure or a new
      // direct argument. The other head remains in the lexical inventory.
      let repeatedTask = false;
      if (competingHead && !nextHead.prefix && definition.semanticClass === "repeat" &&
          nextHead.match.definition.procedural) {
        const after = nextHead.argumentStart, task = nextHead.match.definition;
        const determined = INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[argumentStart]));
        const nounStart = argumentStart + (determined ? 1 : 0);
        const activity = index > nounStart && directNominalArgument(canonicalTokenRange(parts, nounStart, after),
          sourceFor(parts, nounStart, after, sourceText), options)?.role === AdviceArgumentRole.Activity;
        const site = determined && index > nounStart && task.semanticClass === "cleanse" &&
          argumentFromParts(parts, nounStart, index, sourceText, undefined, options)?.role === AdviceArgumentRole.Site;
        if (index === nounStart || activity || site) {
          const following = after < end ? key(parts[after]) : undefined;
          const relation = following && actionArgumentRelation(following);
          const nominal = determined || activity;
          const cleanse = task.semanticClass === "cleanse";
          repeatedTask = !!(nominal && (!following || isPunctuation(following) ||
              ACTION_SEQUENCE_MARKERS.has(following) || ACTION_COORDINATION_CONNECTORS.has(following) ||
              isExplicitPrnClauseLead(parts, after) || isAdviceConditionCue(following) ||
              detachedTimeAt(parts, after, end, sourceText, options)) ||
            after < end && (nominal || cleanse) &&
              cadenceBoundaryNominalAt({ tokens: parts, options, limit: end }, after) ||
            after + 1 < end && relation === AdviceRelation.With && cleanse &&
              argumentFromParts(parts, after + 1, after + 2, sourceText, undefined, options)?.role === AdviceArgumentRole.Substance ||
            after + 1 < end && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
              (relation === AdviceRelation.After || relation === AdviceRelation.In) &&
              durationArgumentAt(parts, after + 1, end, sourceText, 0)?.quantity);
          if (repeatedTask) {
            const surface = canonicalTokenRange(parts, index, after);
            const labels = index === nounStart ? task.activityI18n : undefined;
            repeatedNoun = { end: after, labels: labels ?? (task === resolveMedicationInstructionActionCandidate(surface)
              ? REPEATED_TASK_NOUN_I18N.get(canonicalTokenRange(parts, nounStart, after)) : undefined) };
          }
        }
      }
      // Preserve an entire lexical Amount even when its unit also has
      // an independent verbal reading. Keep that head in the inventory.
      const amountUnit = competingHead && !nextHead.prefix && primaryAmount?.unit &&
        index > doseStart && nextHead.argumentStart === primaryAmount.end;
      // A determiner can introduce an activity's direct object with a
      // repeated procedure as modifier. A new imperative remains available
      // outside the determined nominal or before a separate dose.
      const repeatedObject = competingHead && !nextHead.prefix && definition.procedural &&
        definition.semanticClass === "activity" && index === argumentStart + 1 &&
        INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[argumentStart])) &&
        nextHead.match.definition.semanticClass === "repeat" && nextHead.argumentStart < end &&
        parts[nextHead.argumentStart].kind === LexKind.Word && !heads[nextHead.argumentStart] &&
        !actionAtDirectiveBoundary(parts, nextHead.argumentStart);
      // A terminal purpose complement on a qualified Amount can end in
      // an Activity noun whose form is also a separate directive.
      const nominalHead = amountUnit || repeatedTask || repeatedObject || directActivity || materialModifier ||
        competingHead && !nextHead.prefix && purpose?.start === index && nextHead.argumentStart === purpose.headEnd &&
          (purpose.end === end || ACTION_COORDINATION_CONNECTORS.has(key(parts[purpose.end])) ||
            LIST_SEPARATORS.has(key(parts[purpose.end])) && isPunctuation(key(parts[purpose.end])) ||
            cadenceBoundaryNominalAt({ tokens: parts, options, limit: end }, purpose.end) ||
            actionArgumentRelation(key(parts[purpose.end])) ||
            weekdayNominalAt({ tokens: parts, options, limit: end }, purpose.end) ||
            medicationGuardLeadLexeme(sourceText.slice(parts[purpose.end].sourceStart), false,
              medicationConditionLexicalFeatures(options?.locale))?.start === 0) ||
        competingHead && actionCandidateIsNominalComplement(parts, index, definition,
        options, argumentStart, nextHead.prefix ? undefined : sourceText, end, actionStart, nextHead.argumentStart);
      if (nominalHead && index > argumentStart && ACTION_COORDINATION_CONNECTORS.has(key(parts[index - 1]))) {
        (coordinatedNominalStarts ??= []).push(index);
      }
      if (competingHead && !nominalHead) {
        // Reuse the same head's actual governed argument construction. MIX
        // retains its nominal alternative; a direct Object/accompaniment or
        // Until Result keeps its selected extent. Independent heads remain.
        const additionalResultActivity = definition.procedural &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate && !primaryAmount?.unit &&
          (resultRelationStart !== undefined || definition.argumentParser === "result") &&
          !nextHead.prefix && nextHead.argumentStart === end &&
          activityRelationStart === index - 1 &&
          (actionArgumentRelation(key(parts[index - 1])) === AdviceRelation.Before ||
           actionArgumentRelation(key(parts[index - 1])) === AdviceRelation.After);
        if (leadingCoordination === "unknown" &&
            (additionalResultActivity ||
             (definition.argumentParserConfig?.objectResult || definition.argumentParser === "mix-substance" ||
             accompanimentRelationStart !== undefined &&
               (!definition.argumentParser || definition.argumentParser === "default" ||
                definition.argumentParser === "site-relation" ||
                definition.argumentParser === "amount-duration") ||
             activityRelationStart !== undefined &&
               actionArgumentRelation(key(parts[activityRelationStart])) === AdviceRelation.Until) &&
            canOwnDirective(index, argumentStart, end, definition))) {
          // A selected state can end at a coordinator introducing an
          // independent command. Require the complete local argument and
          // keep a registered longer complement intact.
          let boundary = end;
          if (definition.semanticClass === "avoidance" && !nextHead.prefix &&
              activityRelationStart !== undefined && activityRelationStart + 1 === index &&
              nextHead.argumentStart + 1 < end &&
              (heads[nextHead.argumentStart + 1] &&
                 coordinationConnectorKind(key(parts[nextHead.argumentStart])) !== "unknown" ||
               prefix?.polarity !== AdvicePolarity.Negate && isPunctuation(key(parts[nextHead.argumentStart])) &&
                 LIST_SEPARATORS.has(key(parts[nextHead.argumentStart])) &&
                 detachedTimeAt(parts, nextHead.argumentStart + 1, end, sourceText, options)) &&
              !resolveMedicationInstructionConcept(canonicalTokenRange(parts, index, end), options) &&
              !resolveMedicationInstructionConcept(sourceFor(parts, index, end, sourceText), options)) {
            boundary = nextHead.argumentStart;
          }
          const complete = buildActionFrame(parts, start, boundary, argumentStart, sourceText, 0, 0,
            options, prefix, undefined, undefined, elapsed, match);
          let ownsHeads = Boolean(complete);
          let localResult: typeof completedValence;
          if (complete) for (const other of heads) {
            if (!other || other.actionStart <= actionStart || other.start >= boundary) continue;
            // A nominal head already selected inside the direct Object
            // cannot split that Object off from its own Result criterion.
            const object = complete.frame.args[0];
            const criterion = complete.frame.args[1];
            const ownsObjectHead = definition.semanticClass === "avoidance" && !other.prefix &&
              other.argumentStart === activityRelationStart &&
              object?.role === AdviceArgumentRole.Object && object.span &&
              criterion?.role === AdviceArgumentRole.Result && criterion.relation === AdviceRelation.Until &&
              object.span.start <= parts[other.start].sourceStart &&
              object.span.end === parts[other.argumentStart - 1].sourceEnd &&
              actionCandidateIsNominalComplement(parts, other.start, definition, options, argumentStart, sourceText, end);
            // An opaque Result may cross the original disjunct's Action
            // head. A selected Result cannot consume that conjunct's
            // separately governed endpoint unless a registered nominal
            // actually includes it. By contrast a measured alternative
            // can still describe ability: keep its whole reading too.
            if (other === nextHead && !other.prefix && activityRelationStart !== undefined &&
                activityRelationStart + 2 < index && coordinationConnectorKind(key(parts[index - 1])) === "disjunction") {
              const resultStart = parts[activityRelationStart + 1].sourceStart;
              for (const result of complete.frame.args) {
                if (result.role !== AdviceArgumentRole.Result || result.relation !== AdviceRelation.Until ||
                    result.span?.start !== resultStart || result.span.end < parts[other.argumentStart - 1].sourceEnd ||
                    result.conceptId !== undefined || result.coding || result.codings?.length ||
                    result.components?.length || result.quantity || result.i18n) continue;
                const right = other.argumentStart;
                if (right + 1 < boundary && result.span.end === parts[right - 1].sourceEnd &&
                    actionArgumentRelation(key(parts[right])) === AdviceRelation.Until &&
                    !completeConcept(activityRelationStart + 1, boundary)) {
                  if (prefix?.polarity !== AdvicePolarity.Negate) {
                    alternativeResultEnd = index - 1;
                  } else {
                    const local = buildActionFrame(parts, start, index - 1, argumentStart, sourceText, 0, 0,
                      options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
                    for (const arg of local?.frame.args ?? []) {
                      if (arg.role === AdviceArgumentRole.Result && arg.relation === AdviceRelation.Until &&
                          arg.span?.start === resultStart && arg.span.end === parts[index - 2].sourceEnd) {
                        localResult = local;
                        break;
                      }
                    }
                  }
                } else if (primaryAmount?.unit && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
                    definitionCanRepresentPrimaryAdministration(other.match.definition)) {
                  const doseEnd = explicitDoseLexicalEnd(parts, right, options, boundary);
                  if (doseEnd !== undefined && doseEnd < boundary &&
                      (result.span.end === parts[doseEnd - 1].sourceEnd &&
                         detachedTimeAt(parts, doseEnd, boundary, sourceText, options) ||
                       recurringEventTime(parts, doseEnd, boundary, sourceText, 0, options)))
                    alternativeResultEnd = index - 1;
                }
                break;
              }
            }
            if (localResult) break;
            const owned = ownsObjectHead ||
              governedResultOwnsHead(complete.frame, parts, argumentStart,
                other.start, other.argumentStart, other.prefix, sourceText, options,
                definition.argumentParserConfig?.objectResult, definition.argumentParser === "result") ||
              (definition.argumentParser === "mix-substance" || accompanimentRelationStart !== undefined) &&
                governedNominalOwnsHead(complete.frame, definition, parts,
                  other.start, other.argumentStart, sourceText, options, Boolean(other.prefix));
            if (!owned) { ownsHeads = false; break; }
          }
          if (localResult) {
            completedValence = localResult;
            end = index - 1;
            break;
          }
          if (ownsHeads && complete) {
            if (definition.argumentParser === "mix-substance") governedNominal = complete;
            else {
              // The overt governor has a complete argument daughter. Keep
              // that valence instead of truncating it at an internal head.
              // Every independent head is still enumerated by the outer loop.
              completedValence = complete;
              end = boundary;
              break;
            }
          }
        }
        // A complete registered event nominal keeps its internal action word.
        // Leave its governor and nominal to the actual event daughter; every
        // independent head candidate remains available to the same chart.
        const activity = activityRelationStart === undefined ? undefined
          : activityEventNominalAt({ tokens: parts, options, limit: end }, activityRelationStart + 1);
        // A complete duration-activity constituent keeps its terminal
        // registered nominal even when it also spells a medication head.
        // The argument production distinguishes a bare displacement from
        // an independently governed Duration (e.g. For) plus its Activity.
        if (ownsProcedureDisplacement(definition) &&
            activity?.activity && activity.end === end && !activity.phase &&
            activityRelationStart !== undefined && activityRelationStart > argumentStart) {
          const relation = actionArgumentRelation(key(parts[activityRelationStart]));
          if (relation === AdviceRelation.Before || relation === AdviceRelation.After) {
            const measure = durationArgumentAt(parts, argumentStart, activityRelationStart, sourceText, 0);
            if (measure?.span?.end === parts[activityRelationStart - 1].sourceEnd) break;
          }
        }
        // The competing head discharges the lexical sequencer. The
        // preceding measured Action cannot also take its final word as
        // an unknown Activity (for instance the pronoun in “after that”).
        const sequencer = primaryAmount?.unit && activityRelationStart !== undefined &&
          primaryAmount.end <= activityRelationStart && sequenceConnectorEnd(parts, activityRelationStart) === index &&
          !activity && !resolveMedicationInstructionConcept(canonicalTokenRange(parts, activityRelationStart + 1, index), options);
        // A preposed modifier on a later Action can also be the preceding
        // Method's declared terminal Manner. Retain that actual valence
        // alongside the shorter Action and both competing head readings.
        const modifier = nextHead.prefix?.preposedModifier;
        if (!governedNominal && !separated && modifier?.index === index &&
            nextHead.actionStart === index + 1 && modifier.argument.role === AdviceArgumentRole.Manner &&
            modifier.argument.conceptId && (definition.argumentParser === "container-activity" ||
              (definition.methodBoundMannerConcepts?.indexOf(modifier.argument.conceptId) ?? -1) >= 0)) {
          const complete = buildActionFrame(parts, start, index + 1, argumentStart, sourceText, 0, 0,
            options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
          // A single container modifier carries a typed Manner even
          // when its nominal parser has no other argument to align.
          const direct = complete?.frame.args[0];
          if (modifier.index === argumentStart && direct?.role === AdviceArgumentRole.Manner &&
              !direct.span && direct.conceptId === modifier.argument.conceptId && !direct.relation)
            direct.span = rangeFor(parts, index, index + 1, 0);
          const manner = complete?.frame.args.find(argument => argument.role === AdviceArgumentRole.Manner &&
            argument.conceptId === modifier.argument.conceptId && !argument.relation &&
            argument.span?.start === parts[index].sourceStart && argument.span.end === parts[index].sourceEnd);
          if (manner) {
            governedNominal = complete;
            terminalMethodManner = manner;
          }
        }
        // In a numbered course a complete clock list and its optional
        // Course close the Action. The label belongs to the next head,
        // not to an opaque Object governed by the clock marker.
        if (!wholeNominal && primary && primaryAmount?.unit && !sequencer && !governedNominal &&
            index > primaryAmount.end + 2 && CLOCK_LEAD_TOKENS.has(key(parts[primaryAmount.end])) &&
            definitionCanRepresentPrimaryAdministration(nextHead.match.definition)) {
          const clock = referenceClocksAt(parts, primaryAmount.end, sourceText, 0, options);
          const boundary = clock && localCourseCut?.start === clock.end ? localCourseCut.end : clock?.end;
          if (boundary !== undefined && boundary < index && !clock?.alternative) {
            // A registered treatment onset directly before a second positive
            // measured head belongs to that independent phase. It is not
            // part of the preceding Clock or its Action's selected extent.
            const onset = !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
              !nextHead.prefix && treatmentRelativePeriodStartAt(parts, boundary);
            let nextPhase = onset && onset.tokenEnd === index;
            if (!nextPhase) {
              const initial = ordinalPeriodStageHeaderAt(parts, 0);
              if (initial?.ordinal === 1 && !initial.openEnded) {
                const header = ordinalPeriodStageHeaderAt(parts, boundary);
                nextPhase = !!header && header.tokenEnd === index && header.unit === initial.unit && header.ordinal > 1;
              }
            }
            if (nextPhase && explicitDoseLexicalEnd(parts, nextHead.argumentStart, options, end) !== undefined) {
              end = boundary;
              break;
            }
          }
        }
        // A complete calendar immediately before a withholding head can
        // be its fronted argument. Leave the weekday and its daypart
        // available to both native attachments. Earlier constituents and
        // a registered nominal still have their own lexical valence.
        if (!wholeNominal && primary && !sequencer && !governedNominal && !isPunctuation(key(parts[index - 1])) &&
            prefix?.polarity !== AdvicePolarity.Negate &&
            isMedicationWithholdingHeadCandidate(nextHead.match.definition,
              nextHead.prefix?.polarity === AdvicePolarity.Negate)) {
          const scope = { tokens: parts, options, limit: index };
          for (let at = argumentStart + 1; at < index; at++) {
            const weekday = weekdayNominalAt(scope,
              resolveActionRelationSurface(key(parts[at])) === AdviceRelation.On ? at + 1 : at);
            if (!weekday) continue;
            if (weekday.alternative || EVERY_INTERVAL_TOKENS.has(key(parts[at]))) break;
            if (weekday.end < index &&
                !timeArgumentFromParts(parts, weekday.end, index, sourceText, true, options)) continue;
            const separatedDay = isPunctuation(key(parts[at - 1])) && LIST_SEPARATORS.has(key(parts[at - 1]));
            if (!separatedDay) {
              // An unmarked weekday list or quantified recurrence can
              // be a closed schedule of the earlier dose. An independent
              // conditional target also licenses a weekday on that dose.
              if (weekday.dayOfWeek.length > 1) break;
              let qualified = false;
              if (weekday.end === index) for (let j = nextHead.argumentStart; j < end && !heads[j]; j++) {
                if (relationHasGrammarFeature(resolveActionRelationSurface(key(parts[j])), "conditionalTail") ||
                    weekdayNominalAt({ tokens: parts, options, limit: end }, j)) {
                  qualified = true;
                  break;
                }
              }
              if (qualified) break;
            }
            governedNominal = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
              options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
            pendingCalendar = rangeFor(parts, at, index, 0);
            end = at;
            break;
          }
          if (end < index) break;
        }
        // The leading local Time can precede an entire directional
        // displacement. Keep the Measure with its registered Event when
        // the nominal is also a possible administration head.
        if (definition.semanticClass === "ingest" && activity?.activity && !activity.phase &&
            !nextHead.prefix && nextHead.argumentStart === activity.end &&
            activityRelationStart !== undefined && index === activityRelationStart + 1 &&
            activityRelationStart > argumentStart + 1 &&
            EVENT_TIMING_TOKENS[key(parts[argumentStart])] === EventTiming.Immediate) {
          const relation = actionArgumentRelation(key(parts[activityRelationStart]));
          if (relation === AdviceRelation.Before || relation === AdviceRelation.After) {
            const measure = durationArgumentAt(parts, argumentStart + 1, activityRelationStart, sourceText, 0);
            if (measure?.span?.end === parts[activityRelationStart - 1].sourceEnd &&
                explicitDoseLexicalEnd(parts, activity.end, options, end) === undefined) {
              end = activity.end;
              break;
            }
          }
        }
        end = activity?.end === end || sequencer ? activityRelationStart! : index;
        break;
      }
      const argumentRelation = actionArgumentRelation(key(parts[index]));
      // A delimited, complete native limit is not part of the preceding
      // lexical Time nominal. Close its actual measured Method before the
      // existing adjunct rule decides the limit's local or shared scope.
      if (primary && primaryAmount?.unit && index > primaryAmount.end &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          parts[index - 1].original === "," && MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[index]))) {
        const context = { tokens: parts, options, limit: end };
        const maximum = maximumCountLeadAt(context, index), limit = maximumConstituentAt(context, index, maximum);
        if (!limit && maximum && !prefix && maximumForQuantityEnd(context, maximum) === end) {
          const stop = index - 1, local = stop > primaryAmount.end && closedMeasuredTimePrefix(stop, stop);
          if (stop === primaryAmount.end || local) {
            if (local) completedValence = local;
            end = stop;
            break;
          }
        }
        if (limit && (limit.kind !== "quantity" || !limit.rateDenominator) &&
            limit.tokens[limit.tokens.length - 1].sourceEnd === parts[end - 1].sourceEnd) {
          const stop = index - 1;
          // A standalone quantity ceiling owns the period selected by
          // its governor. The original Amount and its own registered Route
          // end before that governor; the Action cannot borrow its duration.
          if (limit.kind === "quantity" && !prefix) {
            const route = stop > primaryAmount.end && routeEndAt?.(primaryAmount.end, false);
            if (stop === primaryAmount.end || route === stop || route === index) {
              end = stop;
              break;
            }
          }
          const local = !limit.comparative && closedMeasuredTimePrefix(stop, stop);
          if (local) {
            completedValence = local;
            end = stop;
            break;
          }
        }
      }
      // A prepared dose can close only after its own medium. A vehicle
      // quantity is not itself a dose limit or an Activity offset.
      if (definition.argumentParser === "mix-substance") {
        if (argumentRelation === AdviceRelation.In || argumentRelation === AdviceRelation.With) {
          mediumStart = index + 1;
        } else if (measured?.unit && prefix?.polarity !== AdvicePolarity.Negate && !prefix?.modality &&
            mediumStart !== undefined && index > mediumStart) {
          if (preparedOffsetAt(parts, mediumStart, index, end, sourceText, options)) {
            end = index;
            break;
          }
          const lead = key(parts[index]);
          const maximum = MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(lead)
            ? maximumDosePerPeriodAt({ tokens: parts, options, limit: end }, index) : undefined;
          if (maximum && !maximum.rateDenominator ||
              !PRN_STANDALONE_REASON_LEADS.has(lead) && isExplicitPrnClauseLead(parts, index)) {
            const stop = semanticArgumentBounds(parts, mediumStart, index).endExclusive;
            if (stop > mediumStart &&
                !resolveMedicationInstructionConcept(canonicalTokenRange(parts, mediumStart, end), options) &&
                !(options?.instructionConceptMap &&
                  configuredMedium(parts, mediumStart, stop, end, sourceText, options))) {
              const complete = buildActionFrame(parts, start, stop, argumentStart, sourceText, 0, 0,
                options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
              if (complete?.frame.args.some(argument =>
                  (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material) &&
                  (argument.conceptId || argument.coding?.code) &&
                  argument.span?.end === parts[stop - 1].sourceEnd)) {
                completedValence = complete;
                end = stop;
                break;
              }
            }
          }
        }
      }
      if (argumentRelation === AdviceRelation.For && primaryAmount?.unit && primaryAmount.end <= index) {
        purpose = timedActivityNominalAt({ tokens: parts, options, limit: end }, index + 1);
        if (purpose && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
            purpose.end < end && !measuredProductNominal) {
          const next = purpose.end + (isPunctuation(key(parts[purpose.end])) ? 1 : 0);
          const separate = medicationAmountAt({ tokens: parts, options, limit: end }, next);
          if (separate?.unit) {
            const nominal = buildActionFrame(parts, start, purpose.end, argumentStart, sourceText, 0, 0,
              options, prefix, undefined, undefined, elapsed, match, routeEndAt);
            if (nominal?.frame.args.some(isSelectedProductPurpose)) measuredProductNominal = nominal;
          }
        }
      }
      if (relationHasSemanticClass(argumentRelation, "temporal")) activityRelationStart = index;
      if (argumentRelation === AdviceRelation.Until) resultRelationStart = index;
      if (relationHasSemanticClass(argumentRelation, "accompaniment") ||
          relationHasGrammarFeature(argumentRelation, "accompanimentComplement"))
        accompanimentRelationStart = index;
      if (argumentRelation) quantifiedActivity = quantifiedWorkflowActivityAt(parts, index, end, options);
      // An adjacent PRN selects the complete unmeasured head. Its
      // indication cannot also fill the Object slot. Repeat can still
      // select a medication reference instead of an independent task.
      if (index === argumentStart && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          (definitionCanRepresentPrimaryAdministration(definition) ||
            definition.procedural && definition.semanticClass !== "repeat") &&
          !PRN_STANDALONE_REASON_LEADS.has(key(parts[index])) && isExplicitPrnClauseLead(parts, index)) {
        end = index;
        break;
      }
      // A coded Site closes the administration nominal before a separate
      // as-needed clause, which the indication construction then owns.
      if (definition.semanticClass === "administration" && index > argumentStart &&
          prefix?.polarity !== AdvicePolarity.Negate && !prefix?.modality &&
          !PRN_STANDALONE_REASON_LEADS.has(key(parts[index])) && isExplicitPrnClauseLead(parts, index) &&
          codedCompanionEndsAt(parts, argumentStart, index, end, sourceText, options)) {
        end = index;
        break;
      }
      // An actual complete Object cannot absorb an independently selected
      // indication or terminal cadence. Longer registered Objects retain their words.
      if (definition.procedural && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          (definition.argumentParserConfig?.directObjectCategory === "recipient" ||
            definition.semanticClass === "observe") && index > argumentStart) {
        const need = !PRN_STANDALONE_REASON_LEADS.has(key(parts[index])) && isExplicitPrnClauseLead(parts, index);
        const time = !need && !primary && cadenceBoundaryNominalAt({ tokens: parts, options, limit: end }, index, true);
        const stop = time && !time.unresolved && time.end;
        const followingEvent = stop && stop + 1 < end &&
          relationHasSemanticClass(actionArgumentRelation(key(parts[stop])), "temporal")
          ? activityEventNominalAt({ tokens: parts, options, limit: end }, stop + 1) : undefined;
        const boundary = followingEvent?.activity ? followingEvent.end : stop;
        if ((need || boundary && (boundary === end || heads[boundary + 1] && actionAtDirectiveBoundary(parts, boundary + 1))) &&
            !completeConcept(argumentStart, end) &&
            registeredArgumentEnd(parts, argumentStart, end, sourceText, options, AdviceArgumentRole.Object) <= index) {
          const completed = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
            options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
          if (completed?.frame.args.some(argument => argument.role === AdviceArgumentRole.Object &&
              argument.span?.end === parts[index - 1].sourceEnd && (argument.conceptId || argument.coding?.code ||
                !primary && !argument.relation && completed.frame.args.length === 1 &&
                argument.span.start === parts[argumentStart].sourceStart))) {
            completedValence = completed;
            end = index;
            break;
          }
        }
      }
      // An affirmative procedure can close over its actual Site before
      // a quantified Event. Use the same licensed nominal boundary as
      // for a PRN Manner, preserving a longer registered Site.
      const procedure = definition.procedural && !primary && !prefix?.modality &&
        prefix?.polarity !== AdvicePolarity.Negate && index > argumentStart;
      const event = procedure && definition.argumentParser === "site-relation" &&
        definition.administrationMethod && !measured && EVERY_INTERVAL_TOKENS.has(key(parts[index])) &&
        recurringEventAt(parts, index, end, sourceText, 0, options, true);
      const siteEvent = event && (event.end === end || isExplicitPrnClauseLead(parts, event.end));
      if (procedure && (siteEvent || !PRN_STANDALONE_REASON_LEADS.has(key(parts[index])) &&
          isExplicitPrnClauseLead(parts, index))) {
        const completed = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
          options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
        for (const argument of completed?.frame.args ?? []) {
          // The same direct Site can already carry its registered source range.
          // Its exact occurrence, not the absence of provenance, closes it here.
          const directSite = completed?.frame.args.length === 1 && argument.role === AdviceArgumentRole.Site &&
            !argument.relation && (!argument.span || argument.span.start === parts[argumentStart].sourceStart &&
              argument.span.end === parts[index - 1].sourceEnd) &&
            argument.text === sourceFor(parts, argumentStart, index, sourceText);
          if (siteEvent && !directSite) continue;
          if (directSite) {
            if (options?.siteCodeResolvers || options?.siteCodeSuggestionResolvers) continue;
            const map = options?.siteCodeMap;
            let longerSite = false;
            if (map) for (let stop = index + 1; stop <= end; stop++) {
              const surface = sourceFor(parts, argumentStart, stop, sourceText);
              const full = normalizeBodySiteKey(surface);
              const bare = normalizeBodySiteKey(withoutBodySiteNominalArticles(surface));
              if (lookupBodySiteDefinition(map, full) ||
                  full !== bare && lookupBodySiteDefinition(map, bare)) {
                longerSite = true;
                break;
              }
            }
            if (longerSite) continue;
          }
          const span = argument.span ?? (directSite ? rangeFor(parts, argumentStart, index, 0) : undefined);
          if (!span || span.end !== parts[index - 1].sourceEnd) continue;
          const material = argument.role === AdviceArgumentRole.Site ||
            argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material;
          const activity = argument.role === AdviceArgumentRole.Activity &&
            relationHasGrammarFeature(argument.relation, "activityFallback");
          if (!activity && (!material || !argument.conceptId && !argument.coding?.code &&
              !argument.components?.some(component => component.coding?.code))) continue;
          if (options?.instructionConceptMap) {
            let begin = argumentStart;
            while (begin < index && parts[begin].sourceStart < span.start) begin++;
            if (begin === index || registeredArgumentEnd(parts, begin, end, sourceText, options, argument.role) > index)
              continue;
          }
          if (!argument.span) argument.span = span;
          completedValence = completed;
          end = index;
          break;
        }
        if (end === index) break;
      }
      // A complete registered Time has closed this affirmative head's nominal.
      // The following PRN is an independent selected condition daughter, not
      // part of an opaque Object spanning the Time and its reason.
      if (!prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          definitionCanRepresentPrimaryAdministration(definition) &&
          index > argumentStart && isExplicitPrnClauseLead(parts, index)) {
        // A registered Activity closes its own temporal complement
        // before an independently authored PRN, just as a Clock does.
        if (primaryAmount?.unit && activityRelationStart !== undefined &&
            primaryAmount.end <= activityRelationStart && activityRelationStart + 1 < index) {
          const activity = activityEventNominalAt({ tokens: parts, options, limit: end }, activityRelationStart + 1);
          if (activity?.activity && activity.end === index) {
            end = index;
            break;
          }
        }
        // An actual anatomical complement following the measured Amount
        // closes before a PRN lead. An unresolved product stays nominal.
        if (primaryAmount?.unit && primaryAmount.end + 1 < index &&
            BODY_SITE_LOCATIVE_RELATION_ALIASES.has(key(parts[primaryAmount.end])) &&
            !resolveMedicationInstructionConcept(sourceFor(parts, primaryAmount.end, index, sourceText), options) &&
            codingFromSite(sourceFor(parts, primaryAmount.end + 1, index, sourceText), options)) {
          end = primaryAmount.end;
          break;
        }
        // A measured reference can also close at a selected Time or
        // Duration. Only a complete terminal daughter licenses this cut.
        if (primaryAmount?.unit && primaryAmount.end < index && !PRN_STANDALONE_REASON_LEADS.has(key(parts[index]))) {
          // A delimiter belongs to the next condition. Let the same
          // measured Action close on its actual Time before that delimiter.
          const alternative = coordinationConnectorKind(key(parts[index - 1])) === "disjunction";
          const timeEnd = alternative || parts[index - 1].original === "," ? index - 1 : index;
          // A complete measured Action with a terminal Time can stand
          // before a separate PRN alternative. Leave the connector and
          // the PRN daughter for the chart to attach.
          if (alternative && primaryAmount.end < timeEnd && !wholeNominal) {
            const local = buildActionFrame(parts, start, timeEnd, argumentStart, sourceText, 0, 0,
              options, prefix, undefined, undefined, elapsed, match);
            if (local?.frame.args.some(arg => arg.role === AdviceArgumentRole.Time &&
                arg.span?.end === parts[timeEnd - 1].sourceEnd) &&
                local.frame.args.some(arg => arg.role === AdviceArgumentRole.Amount &&
                  arg.span?.end === parts[primaryAmount.end - 1].sourceEnd)) {
              completedValence = local;
              end = timeEnd;
              break;
            }
          }
          // The signed Time and explicit PRN introduce independent
          // lexical daughters. An exact registered Event closes at its
          // own token, even when the PRN also selects a stated reason.
          const exactTimeLead = activityRelationStart ??
            (CLOCK_LEAD_TOKENS.has(key(parts[primaryAmount.end])) ? primaryAmount.end : undefined);
          if (!wholeNominal && exactTimeLead !== undefined &&
              primaryAmount.end <= exactTimeLead && exactTimeLead + 1 < timeEnd &&
              (CLOCK_LEAD_TOKENS.has(key(parts[exactTimeLead])) ||
                relationHasGrammarFeature(actionArgumentRelation(key(parts[exactTimeLead])), "timeComplement"))) {
            let nominal = exactTimeLead + 1;
            while (nominal < timeEnd && EVENT_ARTICLE_TOKENS.has(key(parts[nominal]))) nominal++;
            const event = eventTimingExpressionAt(parts, nominal);
            if (event && nominal + event.length === timeEnd) {
              const spelling = canonicalTokenRange(parts, nominal, timeEnd);
              const provider = options?.instructionConceptMap;
              if (!provider || resolveMedicationInstructionConcept(spelling, options) ===
                    resolveMedicationInstructionConcept(spelling) &&
                  registeredArgumentEnd(parts, exactTimeLead + 1, end, sourceText, options, AdviceArgumentRole.Time) <= timeEnd) {
                end = timeEnd;
                break;
              }
            }
          }
          if (primaryAmount.end < timeEnd && (
              primaryAmount.end + 1 === timeEnd &&
                EVENT_TIMING_TOKENS[key(parts[primaryAmount.end])] === EventTiming.Immediate ||
              referenceClocksAt(parts, primaryAmount.end, sourceText, 0, options)?.extent === timeEnd)) {
            end = timeEnd;
            break;
          }
          const reference = measuredReference ??
            measuredFirstDoseArgumentFromParts(parts, argumentStart, index, sourceText, 0, options);
          if (reference?.span) {
            const complete = buildActionFrame(parts, start, index, argumentStart, sourceText, 0, 0,
              options, prefix, reference, undefined, elapsed, match);
            if (complete && complete.frame.args.indexOf(reference) >= 0) {
              let closed = complete.frame.args.some(argument =>
                argument.span?.end === parts[index - 1].sourceEnd && (argument.role === AdviceArgumentRole.Time ||
                  argument.role === AdviceArgumentRole.Duration || argument.role === AdviceArgumentRole.Substance));
              if (!closed) {
                const after = partIndexAfterAbsoluteSourceEnd(parts, reference.span.end, 0);
                const nominal = after !== undefined && referenceClockNominal(parts, after, index, options);
                if (nominal) closed = referenceClocksAt(parts, nominal.boundary, sourceText, 0, options)?.extent === index;
              }
              if (closed) {
                completedValence = complete;
                end = index;
                break;
              }
            }
          }
        }
        const time = argumentFromParts(parts, argumentStart, index, sourceText, undefined, options);
        if (time?.role === AdviceArgumentRole.Time && (time.conceptId || time.coding?.code)) {
          end = index;
          break;
        }
      }
      // The administration can select an Amount, a medication reference or
      // a registered Manner before a separately spelled Route. A complete
      // nominal containing a route adjective keeps its own extent.
      const nominalBeforeRoute = undosed && index > argumentStart && (index <= mannerLimit ||
        (index === argumentStart + 1 || index === argumentStart + 2 &&
          EVENT_ARTICLE_TOKENS.has(key(parts[argumentStart]))) &&
        MEDICATION_OBJECT_FILLERS.has(key(parts[index - 1])));
      // An implicit administration can take an explicit Route directly
      // when a preparation supplies its Dose. For a more specific Method,
      // only a matching Route can close the head before its indication.
      const directRoute = undosed && index === argumentStart;
      // A complete measured anatomical Site does not absorb a following
      // compatible explicit Route into an unresolved Object. A whole
      // registered Site (including a caller's name) keeps precedence.
      if (primaryAmount?.unit && primaryAmount.end + 1 < index && !wholeNominal &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          (hasRouteMeaning(parts[index]) || options?.routeMap?.[key(parts[index])])) {
        const governor = key(parts[primaryAmount.end]);
        const relation = resolveActionRelationSurface(governor);
        const siteStart = primaryAmount.end + 1;
        const site = (relation && relationHasSemanticClass(relation, "locative") ||
          BODY_SITE_LOCATIVE_RELATION_ALIASES.has(governor))
          ? resolveInstructionSite(sourceFor(parts, siteStart, index, sourceText), options, true) : undefined;
        const hint = site?.definition?.routeHint;
        const route = hint && routeEndAt?.(index, false, hint);
        if (site?.coding && route !== undefined && route <= end &&
            !completeConcept(siteStart, route) &&
            !resolveInstructionSite(sourceFor(parts, siteStart, route, sourceText), options, true)?.coding &&
            (route === end || cadenceBoundaryNominalAt({ tokens: parts, options, limit: end }, route))) {
          end = primaryAmount.end;
          break;
        }
      }
      // A complete selected Material and a matching explicit Route are
      // different local arguments. The route reader owns its exact source;
      // a declared whole Material still licenses its own full nominal.
      if (undosed && definition.procedural && accompanimentRelationStart !== undefined &&
          actionArgumentRelation(key(parts[accompanimentRelationStart])) === AdviceRelation.With &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
        const hint = definition.methodRouteOverride ?? definition.verbRouteHint;
        const materialStart = accompanimentRelationStart + 1;
        if (hint && index > materialStart && (hasRouteMeaning(parts[index]) || options?.routeMap?.[key(parts[index])])) {
          const route = routeEndAt?.(index, false, hint);
          if (route === end && registeredArgumentEnd(parts, materialStart, end, sourceText, options) <= index) {
            const nominal = completeConcept(materialStart, index);
            const qualified = nominal?.role === AdviceArgumentRole.Substance || nominal?.role === AdviceArgumentRole.Material ||
              modifiedMaterial(parts, materialStart, index, sourceText, options);
            if (qualified) { end = index; break; }
          }
        }
      }
      const required = directRoute && definition.argumentParserConfig?.implicitMatchedConcept !== "medication-administration"
        ? definition.methodRouteOverride ?? definition.verbRouteHint : undefined;
      if ((measured?.unit && measured.end === index || participantMeasureEnd === index || nominalBeforeRoute || directRoute) &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
        const route = routeEndAt?.(index, Boolean(argumentRelation), required);
        // A lexical route may include the terminal punctuation daughter.
        const routeEnd = route !== undefined && route > end
          ? semanticArgumentBounds(parts, index, route).endExclusive : route;
        if (routeEnd !== undefined && routeEnd <= end &&
            (index === participantMeasureEnd && !completeConcept(argumentStart, routeEnd) ||
              routeEnd === end || isExplicitPrnClauseLead(parts, routeEnd) ||
              cadenceBoundaryNominalAt({ tokens: parts, options, limit: end }, routeEnd) ||
              singleOccurrencePhraseAt({ tokens: parts, options, limit: end }, routeEnd)?.length === end - routeEnd ||
              indicatedAdministrationEvent(parts, routeEnd, end, sourceText, options) ||
              relationHasGrammarFeature(actionArgumentRelation(key(parts[routeEnd])), "accompanimentComplement")) &&
            !resolveMedicationInstructionConcept(canonicalTokenRange(parts, index, routeEnd), options)) {
          if (!nominalBeforeRoute) {
            end = index;
            break;
          }
          const whole = argumentFromParts(parts, argumentStart, routeEnd, sourceText, undefined, options);
          const reference = whole && whole.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(whole)
            ? argumentFromParts(parts, argumentStart, index, sourceText, undefined, options) : undefined;
          if (reference?.conceptId && !reference.relation && !reference.components?.length && !reference.quantity &&
              (reference.conceptId === "product" && reference.role === AdviceArgumentRole.Theme ||
                definition.applicationVerb && reference.role === AdviceArgumentRole.Manner)) {
            end = index;
            break;
          }
        }
      }
      if ((directRoute || primaryAmount?.unit && primaryAmount.end === index) &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          indicatedAdministrationEvent(parts, index, end, sourceText, options)) {
        end = index;
        break;
      }
      // An independent indication or point may follow a measured noun.
      // Do not include it in the product, or split a whole registered one.
      if (productStart !== undefined && measured && productStart > measured.end && index > productStart &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
        const lead = key(parts[index]);
        const point = EVERY_INTERVAL_TOKENS.has(lead)
          ? recurringEventAt(parts, index, end, sourceText, 0, options, true) : undefined;
        if (point && point.end < end && relationHasGrammarFeature(actionArgumentRelation(key(parts[point.end])),
            "accompanimentComplement") && !completeConcept(productStart, point.end))
          preparationCadence = rangeFor(parts, index, point.end, 0);
        if ((point?.end === end || isExplicitPrnClauseLead(parts, index) ||
            EVENT_TIMING_TOKENS[lead] === EventTiming.Immediate ||
            DURATION_LEAD_TOKENS.has(lead) && durationNominalAt(parts, index, end)) &&
            !completeConcept(productStart, end)) {
          end = index;
          break;
        }
      }
      // The registered clock ends before this separately counted occurrence.
      // Keep the clock as Time on the original measured Action; extending it
      // through the count would turn both daughters into one opaque Object.
      if (primaryAmount?.unit && primaryAmount.end === index && !prefix?.modality &&
          prefix?.polarity !== AdvicePolarity.Negate && CLOCK_LEAD_TOKENS.has(key(parts[index]))) {
        const clock = referenceClocksAt(parts, index, sourceText, 0, options, end);
        const count = clock && clock.end < end && countFrequencyNominalAt({ tokens: parts, options, limit: end }, clock.end);
        if (clock && !clock.alternative && clock.args.length === 1 && count && count.schedule.count === 1 &&
            !count.schedule.frequency && !count.schedule.period &&
            count.end === semanticArgumentBounds(parts, index, end).endExclusive &&
            !completeConcept(index, count.end) && !completeConcept(index + 1, count.end)) {
          end = clock.end;
          break;
        }
      }
      // A registered PRN or marked count remains its own lexical daughter.
      if (primaryAmount?.unit && primaryAmount.end === index &&
          (isExplicitPrnClauseLead(parts, index) ||
           markedCountNominalAt({ tokens: parts, options, limit: end }, index) ||
           !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
             authoredOccurrenceMaximumAt({ tokens: parts, options, limit: end }, index) ||
           singleOccurrencePhraseAt({ tokens: parts, options, limit: end }, index)?.length === end - index)) {
        end = index;
        break;
      }
      if (prefix?.polarity !== AdvicePolarity.Negate &&
          (governingRelation || primaryAmount?.unit && activityRelationStart !== undefined) &&
          MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[index]))) {
        const context = { tokens: parts, options, limit: end };
        if (governingRelation && independentActivityMaximumAt(context, governingRelation, start, index) ||
            primaryAmount?.unit && activityRelationStart !== undefined && primaryAmount.end <= activityRelationStart &&
            independentActivityMaximumAt(context, actionArgumentRelation(key(parts[activityRelationStart])),
              activityRelationStart + 1, index)) {
          end = index;
          break;
        }
      }
      // A measured medication and its complete anatomical recipient cannot
      // own an independent occurrence limit as part of an opaque Site.
      if (primaryAmount?.unit && primaryAmount.end < index && !prefix?.modality &&
          prefix?.polarity !== AdvicePolarity.Negate && (MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[index])) ||
          argumentRelation === AdviceRelation.For) &&
          (authoredOccurrenceMaximumAt({ tokens: parts, options, limit: end }, index) ||
           markedCountNominalAt({ tokens: parts, options, limit: end }, index))) {
        const relation = resolveActionRelationSurface(key(parts[primaryAmount.end]), ["locative"]);
        const siteStart = primaryAmount.end + (relationHasSemanticClass(relation, "locative") ? 1 : 0);
        const site = siteStart < index && argumentFromParts(parts, siteStart, index, sourceText, undefined, options);
        if (site && site.role === AdviceArgumentRole.Site && (site.coding?.code || site.conceptId)) {
          let registeredEnd = registeredArgumentEnd(parts, siteStart, end, sourceText, options, AdviceArgumentRole.Site);
          if (options?.siteCodeMap) registeredBodySitePrefixes(parts, siteStart, end, sourceText, options.siteCodeMap,
            () => true, last => { if (last > registeredEnd) registeredEnd = last; });
          if (registeredEnd <= index) {
            end = index;
            break;
          }
        }
      }
      // The selected elapsed complement closes this Repeat. A medication
      // occurrence limit is independent of that Duration and of the guard.
      if (definition.semanticClass === "repeat" && prefix?.polarity !== AdvicePolarity.Negate &&
          MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[index])) && index > argumentStart) {
        const limit = maximumConstituentAt({ tokens: parts, options, limit: end }, index);
        // A closed elapsed complement licenses a second lexical
        // reading before a generic count. Keep the original reading
        // as well. Only the selected daughters can resolve the scope.
        const genericLimit = limit?.kind === "occurrence" && limit.occurrenceScope === "generic" &&
          limit.headStart + limit.tokens.length === end;
        if (limit?.kind === "occurrence" && (limit.occurrenceScope === "medication" || genericLimit)) {
          const stop = semanticArgumentBounds(parts, argumentStart, index).endExclusive;
          const complete = buildActionFrame(parts, start, stop, argumentStart, sourceText, 0, 0,
            options, prefix, undefined, undefined, elapsed, match);
          const args = complete?.frame.args, time = args?.[args.length - 1];
          if (args && time && isElapsedRepeatReference(time) && time.span?.end === parts[stop - 1].sourceEnd) {
            const nominal = args.length === 2 ? args[0] : undefined;
            if (genericLimit && (args.length === 1 ||
                nominal && (nominal.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(nominal) ||
                  nominal.role === AdviceArgumentRole.Amount && nominal.quantity?.unit))) elapsedRepeatCandidate = complete;
            if (!genericLimit) {
              completedValence = complete;
              end = stop;
              break;
            }
          }
        }
      }
      // A complete Time closes before a separate typed maximum adjunct.
      // Whole registered nominals and negative directives retain their scope.
      if (prefix?.polarity !== AdvicePolarity.Negate &&
          definitionCanRepresentPrimaryAdministration(definition) &&
          MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[index])) &&
          maximumConstituentAt({ tokens: parts, options, limit: end }, index) &&
          argumentFromParts(parts, argumentStart, index, sourceText, undefined, options)?.role === AdviceArgumentRole.Time) {
        end = index;
        break;
      }
      // An interval unit can also have an independent cadence reading.
      // Do not split the course's own qualified Duration at that unit.
      if (definition.semanticClass === "course") {
        const header = followingCourseDurationHeaderAt(parts, index);
        if (header && header.tokenEnd <= end) courseDurationEnd = header.tokenEnd;
        if (index < courseDurationEnd) continue;
      }
      // A complete quantified Event can fill the same terminal Time
      // valence as numeric cadence. A competing registered noun retains
      // its exact author-defined meaning.
      const time = EVERY_INTERVAL_TOKENS.has(key(parts[index])) &&
        !wholeNominal && !prefix?.modality && definition.procedural && !dependentRepeat &&
        recurringEventAt(parts, index, end, sourceText, 0, options);
      if (time && time.end === end && time.args.length === 1) {
        const noun = argumentStart < index
          ? argumentFromParts(parts, argumentStart, index, sourceText, undefined, options) : undefined;
        const nominal = noun && (noun.conceptId || noun.coding?.code)
          ? { role: noun.role, conceptId: noun.conceptId } : undefined;
        const complete = buildActionFrame(parts, start, end, argumentStart, sourceText, 0, 0,
          options, prefix, undefined, { start: index, args: time.args, nominal }, elapsed, match, routeEndAt);
        if (complete) {
          completedValence = complete;
          break;
        }
      }
      const nominal = cadenceBoundaryNominalAt({ tokens: parts, options }, index);
      if (!nominal) continue;
      const cadenceEnd = nominal.end;
      // A distributive period can also name a cadence. Keep the
      // selected denominator local to its negative comparative.
      if (parts[index].unitDenominator && prefix?.polarity === AdvicePolarity.Negate &&
          definition.semanticClass === "administration") {
        const amount = parseQuantityArgument(parts, argumentStart, index, sourceText, 0, options);
        if (comparativeDoseWindow({ parts, argumentStart, segmentEnd: end,
            input: sourceText, offset: 0, options, amount }, true)) continue;
      }
      // A Repeat without medication valence takes its own recurrence.
      // A guarded Repeat can select a Site and cadence in either order
      // without making that conditional cadence a standing regimen.
      if (definition.semanticClass === "repeat" && definition.procedural &&
          !definition.argumentParserConfig?.directObjectRole && !definition.argumentParserConfig?.directObjectCategory &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          !wholeNominal && !nominal.unresolved && nominal.schedule.period &&
          !nominal.schedule.when?.length && nominal.eventStart === undefined && cadenceEnd <= end) {
        // A local indication or an alternative procedure can close
        // the Site and cadence together. Leave the following daughter
        // separate, including a competing medication administration.
        const first = index === argumentStart;
        const local = definition.definesDose === false || definition.acceptsAmount === false;
        const alternativeAt = (at: number) => {
          if (coordinationConnectorKind(key(parts[at])) !== "disjunction") return false;
          const other = heads[at + 1];
          if (!other) return false;
          const action = other.match.definition;
          if (local && !other.prefix && definitionCanRepresentPrimaryAdministration(action) &&
              action.acceptsAmount !== false && action.definesDose !== false) return true;
          return !action.acceptsAmount && !action.definesDose &&
            (other.prefix?.polarity === AdvicePolarity.Negate || !definitionCanRepresentPrimaryAdministration(action));
        };
        let edge = cadenceEnd;
        if (first) while (edge < end && !isAdviceConditionCue(key(parts[edge])) &&
            !isExplicitPrnClauseLead(parts, edge) && !delimitedRepeatIndication(parts, edge) && !alternativeAt(edge)) edge++;
        const indicated = edge < end && (first ? edge > cadenceEnd :
          isAdviceConditionCue(key(parts[edge])) || isExplicitPrnClauseLead(parts, edge) ||
          delimitedRepeatIndication(parts, edge) || alternativeAt(edge));
        const time = (indicated || local && edge === end) &&
          cadenceTimeArgument(nominal.schedule, rangeFor(parts, index, cadenceEnd, 0),
            sourceFor(parts, index, cadenceEnd, sourceText));
        if (time && isCadenceArgument(time)) {
          const selected = buildActionFrame(parts, start, edge, first ? cadenceEnd : argumentStart,
            sourceText, 0, 0, options, prefix, measuredReference,
            { start: first ? edge : index, args: [time], nominal: { role: AdviceArgumentRole.Site } }, elapsed, match, routeEndAt);
          if (selected) {
            end = edge;
            completedValence = selected;
            break;
          }
        }
      }
      // A complete marked count and the quantified Event form one
      // Time. Keep the local indication outside that whole constituent.
      if (cadenceEnd < end && dependentRepeat && !prefix?.modality &&
          prefix?.polarity !== AdvicePolarity.Negate) {
        // A weekday can begin at the right edge of a count, while
        // a daypart can already be its first selected position.
        const at = nominal.eventStart !== undefined ? nominal.eventStart - 1 :
          EVERY_INTERVAL_TOKENS.has(key(parts[cadenceEnd - 1])) ? cadenceEnd - 1 : cadenceEnd;
        const count = at > index && (EVERY_INTERVAL_TOKENS.has(key(parts[at])) ||
          weeklyWeekdayFromSurface(key(parts[at]))) ?
          countFrequencyNominalAt({ tokens: parts, options, limit: at }, index) : undefined;
        if (count?.schedule.count && count.end === at) {
          const registered = registeredArgumentEnd(parts, index, end, sourceText, options, AdviceArgumentRole.Object);
          if (registered > index) {
            index = registered - 1;
            continue;
          }
          // The nominal can describe just the first position. An
          // overt coordination or clock belongs to the same Event.
          const time = recurringEventAt(parts, at, end, sourceText, 0, options, true);
          if (!time && options?.instructionConceptMap &&
              recurringEventAt(parts, at, end, sourceText, 0, undefined, true)) continue;
          if (time && time.end >= cadenceEnd && time.end < end) {
            const indication = indicatedRepeatTimeEnd(parts, time.end) ??
              (repeatPurposeAt(parts, time.end) || isAdviceConditionCue(key(parts[time.end])) ? time.end : undefined);
            if (indication && indication < end) {
              end = indication;
              break;
            }
          }
        }
      }
      // A numeral can precede a separately quantified Event or
      // a registered direct Object. Neither licenses taking that
      // same numeral as the frequency of a shorter nominal.
      if (index === argumentStart && dependentRepeat && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          cadenceEnd > index + 1) {
        // A marked occurrence count can select the same independently
        // quantified Event as an unmarked numeral. Keep both daughters.
        if (nominal.eventStart !== undefined && nominal.eventStart > index + 1 &&
            EVERY_INTERVAL_TOKENS.has(key(parts[nominal.eventStart - 1])) && nominal.schedule.frequency) continue;
        if (repeatNumeral(parts, index, index + 1, options) &&
            (closedCadenceNominalEnd({ tokens: parts, options, limit: end }, index + 1) === cadenceEnd ||
             options?.instructionConceptMap &&
               registeredArgumentEnd(parts, index + 1, end, sourceText, options, AdviceArgumentRole.Object) > index + 1))
          continue;
      }
      // A quantified Event can itself be a frequency. A shorter
      // calendar reading must not split off the rest of the direct
      // nominal or a governed adjunct of that same Repeat. A separate
      // course, however, can still bound an independent schedule.
      if (definition.semanticClass === "repeat" &&
          index > argumentStart && cadenceEnd < end && nominal.schedule.when?.length === 1 &&
          !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
          !durationNominalAt(parts, cadenceEnd, end)) {
        const time = recurringEventAt(parts, index, end, sourceText, 0, options, true);
        // An administration head can close before its independent
        // cadence when a typed adjunct follows. Only an open nominal
        // requires the longer Object on that reading.
        const next: AnnotatedLexToken = parts[cadenceEnd];
        if (time && time.args[0].span?.end === parts[cadenceEnd - 1].sourceEnd &&
            (time.end === cadenceEnd || time.end < end && !durationNominalAt(parts, time.end, end)) &&
            time.args[0].normalized === nominal.schedule.when[0] &&
            (dependentRepeat || next.kind === LexKind.Word && !next.canonical && !next.annotations &&
              !actionArgumentRelation(key(next)) && !isExplicitPrnClauseLead(parts, cadenceEnd) &&
              !terminalMannerArgument(parts, cadenceEnd, cadenceEnd + 1, sourceText, 0, options))) {
          index = cadenceEnd - 1;
          continue;
        }
      }
      // A cadence may intervene before the quantified medium of a
      // preparation. Admit the complete frame beside the shorter head
      // only when its own valence licenses the entire measured nominal.
      if (leadingCoordination === "unknown" && !nominal.unresolved && nominal.eventStart === undefined &&
          !nominal.schedule.when?.length && cadenceEnd < end &&
          (definition.argumentParser === "mix-substance" || definition.argumentParser === "amount-material-destination")) {
        let first = argumentStart, relationStart = cadenceEnd;
        if (index === argumentStart) {
          first = cadenceEnd;
          const amount = medicationAmountAt({ tokens: parts, options, limit: end }, first);
          if (amount?.unit) relationStart = amount.end;
        }
        const relation = actionArgumentRelation(key(parts[relationStart]));
        if (relationStart + 1 < end && (relationHasSemanticClass(relation, "locative") ||
            relationHasSemanticClass(relation, "accompaniment") ||
            relationHasGrammarFeature(relation, "accompanimentComplement"))) {
          const cadence = rangeFor(parts, index, cadenceEnd, 0);
          const target = relationStart + 1;
          let stop = target + 1;
          while (stop < end && (!elapsedArgumentEndsAt(parts, stop, options) ||
              dottedDoseUnitAt(parts, stop - 1) && stop + 1 < end) &&
              !((ACTION_COORDINATION_CONNECTORS.has(key(parts[stop])) ||
                 ACTION_DISCOURSE_CONNECTORS.has(key(parts[stop]))) && heads[stop + 1]?.prefix) &&
              (!actionArgumentRelation(key(parts[stop])) ||
               ACTION_COORDINATION_CONNECTORS.has(key(parts[stop - 1])) &&
               actionArgumentRelation(key(parts[stop])) === relation)) stop++;
          // Establish the nominal daughter before constructing a frame.
          // A calendar or an unlicensed coordination is not a single
          // medium, even when its governor admits a second reading.
          let members = argumentCoordinationMembers(parts, target, stop);
          const measure = parseQuantityArgument(parts, target, members[0]?.end ?? stop, sourceText, 0, options);
          // A configured Material can consume the words of an apparent
          // successor. Check its measured nominal before reducing the
          // connective to independently headed members.
          const declaredMediumEnd = (from: number) => Math.max(
            registeredArgumentEnd(parts, from, end, sourceText, options, AdviceArgumentRole.Material),
            registeredArgumentEnd(parts, from, end, sourceText, options, AdviceArgumentRole.Substance));
          const wholeMedium = measure?.quantity?.unit && options?.instructionConceptMap
            ? measuredNominalRange(parts, target, end, measure) : undefined;
          const wholeEnd = wholeMedium && !wholeMedium.suffix ? declaredMediumEnd(wholeMedium.start) : undefined;
          const declared = wholeMedium && wholeEnd !== undefined && wholeEnd > stop &&
            (configuredInstructionConcept(sourceFor(parts, wholeMedium.start, wholeEnd, sourceText), options) ??
             configuredInstructionConcept(canonicalTokenRange(parts, wholeMedium.start, wholeEnd), options));
          if (declared && wholeEnd !== undefined) stop = wholeEnd;
          const hasHead = (start: number, end: number) =>
            heads.some(other => other && other.start >= start && other.start < end);
          let shared: ReturnType<typeof measuredMediumChoice>, chosenCompanions: AdviceArgument[] | undefined;
          if (!declared && measure?.quantity?.unit && options?.instructionConceptMap && stop + 1 < end) {
            const connector = coordinationConnectorKind(key(parts[stop]));
            if (connector === "conjunction" || connector === "disjunction") {
              const next = stop + 1, last = declaredMediumEnd(next);
              if (last > next) {
                const extended = argumentCoordinationMembers(parts, target, last);
                // The original nominal coordination determines whether the
                // complete declared conjunct belongs to this vehicle.
                shared = measuredMediumChoice(parts, extended, measure, sourceText, relation, hasHead, options, routeEndAt);
                if (shared) {
                  stop = last;
                  members = extended;
                  if (connector === "conjunction") {
                    const compounds: AdviceArgument[] = [];
                    for (const member of extended) {
                      const part = quantifiedEntityArgument(parts, member.start, member.end, sourceText, 0,
                        AdviceArgumentRole.Substance, options);
                      if (!part?.conceptId || !selectedMaterialNominal(part)) break;
                      compounds.push(part);
                    }
                    if (compounds.length === extended.length) chosenCompanions = compounds;
                  }
                }
              }
            }
          }
          const coordinated = !declared && members.length > 1 && measure?.quantity?.unit && measure.span;
          if (!shared && coordinated)
            shared = measuredMediumChoice(parts, members, measure, sourceText, relation, hasHead, options, routeEndAt);
          const after = !declared && !shared && measure?.quantity?.unit && measure.span
            ? partIndexAfterAbsoluteSourceEnd(parts, measure.span.end, 0) : undefined;
          let calendar = after !== undefined
            ? measuredMediumBeforeCalendar(parts,
                after < stop && dottedDoseUnitAt(parts, after - 1) === measure?.quantity?.unit ? after + 1 : after,
                members[0]?.end ?? stop, stop, sourceText, options)
            : undefined;
          if (calendar !== undefined && measure?.span && measure.span.start !== parts[target].sourceStart) {
            const before = partIndexForAbsoluteSourceStart(parts, measure.span.start, 0);
            const nounRole = before === undefined || before <= target ? undefined :
              declaredNominalRole(parts, target, before, sourceText, options);
            if (nounRole !== AdviceArgumentRole.Material && nounRole !== AdviceArgumentRole.Substance)
              calendar = undefined;
          }
          if (calendar !== undefined) stop = calendar;
          else if (coordinated && !shared && relationHasSemanticClass(relation, "locative")) {
            // A later head cannot reopen the first measured complement
            // as a Route and a second Dose.
            const firstEnd = members[0].end;
            const noun = measuredNominalRange(parts, target, firstEnd, measure);
            const role = noun && declaredNominalRole(parts, noun.start, noun.end, sourceText, options);
            if (noun && !hasHead(target, firstEnd) &&
                (role === AdviceArgumentRole.Material || role === AdviceArgumentRole.Substance ||
                  role === undefined && !noun.suffix && unregisteredMediumNoun(parts, noun.start, noun.end, options)))
              stop = firstEnd;
            // A separately declared complement keeps its own lexical role.
            // Only the preceding measurement belongs to this medium.
            else if (noun && role && measure.span?.start === parts[target].sourceStart)
              stop = partIndexAfterAbsoluteSourceEnd(parts, measure.span.end, 0) ?? stop;
          }
          const simple = members.length === 1 || members.length > 1 && stop <= members[0].end;
          const unmeasured = measure && measure.quantity?.unit ? undefined :
            resolveMedicationInstructionConcept(canonicalTokenRange(parts, target, stop), options);
          const licensed = measure && measure.quantity?.unit && (declared || simple || shared === true ||
            definition.argumentParser === "mix-substance" && shared) ||
            unmeasured?.role === AdviceArgumentRole.Substance || unmeasured?.role === AdviceArgumentRole.Material;
          const complete = licensed ? buildActionFrame(parts, start, stop, first, sourceText, 0, 0, options, prefix,
            undefined, undefined, undefined, match, routeEndAt, cadence,
            shared && shared !== true ? shared : undefined, chosenCompanions) : undefined;
          const ownsTheme = first === relationStart || complete?.frame.args.some(argument =>
            (argument.role === AdviceArgumentRole.Theme || argument.role === AdviceArgumentRole.Amount) &&
            argument.quantity?.unit && argument.span?.end === parts[(first === argumentStart ? index : relationStart) - 1].sourceEnd);
          const completeCompanions = complete && chosenCompanions &&
            chosenCompanions.every(part => complete.frame.args.some(argument => argument.relation === relation &&
              part.role === argument.role && part.conceptId === argument.conceptId &&
              part.span?.start === argument.span?.start && part.span?.end === argument.span?.end));
          if (complete && ownsTheme && (completeCompanions || complete.frame.args.some(argument =>
              (argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Substance ||
                argument.role === AdviceArgumentRole.Destination) &&
              argument.relation === relation && argument.span?.start === parts[target].sourceStart &&
              argument.span.end === parts[stop - 1].sourceEnd &&
              (declared ? argument.conceptId === declared.code && argument.role === declared.role :
                argument.conceptId || argument.coding?.code || argument.components?.length ||
                argument.quantity?.unit && (simple || shared) &&
                !heads.some(other => other && other.start >= target && other.start < stop))))) {
            governedNominal = complete;
            preparationCadence = cadence;
            // With both the measured nominal and the following calendar
            // closed, the competing short head cannot independently reuse
            // the same numeral as an anonymous Dose.
            if (calendar !== undefined && first < relationStart && measure?.span)
              preparedMedium = complete.frame.args.find(argument =>
                (argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Substance) &&
                argument.relation === relation && argument.quantity?.unit &&
                argument.span?.start === parts[target].sourceStart);
          }
        }
      }
      // A daily Event may itself also be a registered frequency. Keep the
      // complete nominal local to an adjacent measured reference in that case.
      if (primaryAmount?.unit && nominal.schedule.when?.length === 1 &&
          EVERY_INTERVAL_TOKENS.has(key(parts[index])) && prefix?.polarity !== AdvicePolarity.Negate) {
        const time = measuredFirstDoseArgumentFromParts(parts, argumentStart, index, sourceText, 0, options);
        const after = time?.span && partIndexAfterAbsoluteSourceEnd(parts, time.span.end, 0);
        const relation = after !== undefined && after < index ? actionArgumentRelation(key(parts[after])) : undefined;
        const bound = after !== undefined && (relationHasGrammarFeature(relation, "includeDuration") ||
            relationHasGrammarFeature(relation, "durationComplement"))
          ? durationArgumentAt(parts, after, index, sourceText, 0) : undefined;
        if (time && (after === index || bound?.span?.end === parts[index - 1].sourceEnd)) {
          measuredReference = time;
          index = cadenceEnd - 1;
          continue;
        }
      }
      // The measured reference can follow a complete cadence. Only the
      // exact Amount + cadence + measured Time licenses this local order;
      // ordinary recurring doses and opaque intervening text stay separate.
      if (primaryAmount?.unit && primaryAmount.end === index && cadenceEnd < end &&
          !nominal.unresolved && nominal.eventStart === undefined && !nominal.schedule.when?.length &&
          prefix?.polarity !== AdvicePolarity.Negate) {
        const duration = durationArgumentAt(parts, cadenceEnd, end, sourceText, 0);
        if (duration) {
          const cadence = cadenceTimeArgument(nominal.schedule, rangeFor(parts, index, cadenceEnd, 0),
            sourceFor(parts, index, cadenceEnd, sourceText));
          const amount = parseQuantityArgument(parts, argumentStart, index, sourceText, 0, options);
          const time = measuredFirstDoseArgument({ parts, argumentStart, segmentEnd: end, input: sourceText,
            offset: 0, options, duration, amount }, cadence);
          if (time) {
            measuredReference = time;
            referenceCadence = cadence;
            index = cadenceEnd - 1;
            continue;
          }
        }
      }
      // An explicit measured target and its registered ocular Site complete
      // this withholding head's nominal before a homographic cadence can split it.
      const targetSite = definition.argumentParserConfig?.medicationConditionEffect
        ? getPrimarySiteMeaningCandidate(parts[index]) : undefined;
      if (targetSite?.route && OCULAR_ROUTE_CODES.has(targetSite.route)) {
        const target = medicationAmountAt({ tokens: parts, options, limit: index }, argumentStart);
        if (target?.unit && target.end === index && !NON_OCULAR_DOSE_UNITS.has(target.unit)) continue;
      }
      // The selected head has an overt, unquantified Substance followed by
      // its own lexical Time. Keep both on that occurrence; a preceding
      // measured head cannot borrow the cadence across this one.
      if (primary && !primaryAmount && index > argumentStart && cadenceEnd <= end &&
          !nominal.unresolved && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate) {
        let nominalHead = argumentStart;
        while (nominalHead < index && EVENT_ARTICLE_TOKENS.has(key(parts[nominalHead]))) nominalHead++;
        if (nominalHead > argumentStart && completeConcept(nominalHead, end)?.role === AdviceArgumentRole.Substance) break;
        const noun = completeConcept(argumentStart, index) ?? (nominalHead > argumentStart && nominalHead < index
          ? completeConcept(nominalHead, index) : undefined);
        if (!noun || noun.role === AdviceArgumentRole.Substance) {
          const longer = registeredArgumentEnd(parts, nominalHead, end, sourceText, options, AdviceArgumentRole.Substance);
          if (longer > index) { index = longer - 1; continue; }
          const qualified = cadenceEnd < end &&
            qualifiedRecurrenceTiming(parts, index, end, sourceText, true, false, false, dates, options, nominal);
          const extent = qualified ? qualified.end : cadenceEnd;
          const time = !qualified && cadenceTimeArgument(nominal.schedule, rangeFor(parts, index, cadenceEnd, 0),
            sourceFor(parts, index, cadenceEnd, sourceText));
          const args = qualified ? qualified.args : time && isCadenceArgument(time) ? [time] : undefined;
          if (args && extent === end) {
            const complete = buildActionFrame(parts, start, extent, argumentStart, sourceText, 0, 0, options,
              prefix, undefined, { start: index, args, nominal: { role: AdviceArgumentRole.Substance, conceptId: noun?.code } }, elapsed, match, routeEndAt);
            if (complete) { completedValence = complete; break; }
          }
        }
      }
      // The declared object-time valence owns this complete Time daughter.
      // Its closed frame cannot also end before that selected argument.
      if (leadingCoordination === "unknown" && definition.argumentParser === "object-time" && cadenceEnd === end) {
        const complete = buildActionFrame(parts, start, end, argumentStart, sourceText, 0, 0,
          options, prefix, undefined, undefined, elapsed, match);
        if (complete?.frame.args.some(argument => argument.role === AdviceArgumentRole.Time &&
            argument.span?.start === parts[index].sourceStart && argument.span.end === parts[end - 1].sourceEnd)) {
          completedValence = complete;
          break;
        }
      }
      if (leadingCoordination === "unknown" && prefix?.polarity !== AdvicePolarity.Negate &&
          (definition.argumentParser === "amount-duration" ||
           definition.argumentParser === "site-relation" && definition.acceptsAmount)) {
        const selected = elapsedAfterCadence(parts, actionStart, argumentStart, index, sourceText, 0, options);
        if (selected && selected.end <= end) {
          elapsed = selected;
          index = selected.end - 1;
          continue;
        }
      }
      // The explicit indication before a selected cadence is an
      // adjunct to Repeat. The preceding nominal, if any, still has to
      // meet the action's own Object or Amount requirements.
      if (!wholeNominal && definition.semanticClass === "repeat" && prefix?.polarity !== AdvicePolarity.Negate &&
          index > argumentStart && !(options?.instructionConceptMap && resolveMedicationInstructionConcept(
            canonicalTokenRange(parts, argumentStart, index), options))) {
        let lead = argumentStart;
        while (lead < index && (PRN_STANDALONE_REASON_LEADS.has(key(parts[lead])) ||
            !isExplicitPrnClauseLead(parts, lead))) lead++;
        if (lead < index) {
          end = lead;
          break;
        }
      }
      cadenceBoundary = index;
      end = index;
      break;
    }
    // A dangling governor/coordinator is an independent lexical daughter, not
    // part of the preceding head's opaque object.
    if (!wholeNominal) while (end > argumentStart &&
        (ACTION_COORDINATION_CONNECTORS.has(key(parts[end - 1])) ||
         ACTION_DISCOURSE_CONNECTORS.has(key(parts[end - 1])) && !!heads[end] ||
         actionArgumentRelation(key(parts[end - 1])) ||
         /^[,;:]$/u.test(key(parts[end - 1])))) end--;
    let unresolvedCoordinationTail: HpsgInstructionDirective["unresolvedCoordinationTail"];
    if (leadingCoordination !== "unknown") {
      const argument = leadingCoordinationStart + 1 < end
        ? argumentFromParts(parts, leadingCoordinationStart + 1, end, sourceText, undefined, options) : undefined;
      if (argument?.role === AdviceArgumentRole.Object && !argument.relation && !hasAdviceArgumentFacts(argument))
        unresolvedCoordinationTail = { argument: { ...argument, span: rangeFor(parts, leadingCoordinationStart + 1, end, 0) },
          coordination: leadingCoordination, sourceRange: rangeFor(parts, argumentStart, end, 0) };
      // The coordinator and its nominal never become this head's direct Object.
      end = argumentStart;
    }
    let built = completedValence ?? buildActionFrame(parts, start, end, argumentStart, sourceText, 0, 0,
      options, prefix, measuredReference, undefined, elapsed, match, routeEndAt,
      definition.argumentParser === "object-amount-material" ? preparationCadence : elapsed?.cadence);
    // A governed complete Duration is not an opaque physical Object.
    // Without the selected head's occurrence-duration license the same
    // temporal daughter can still qualify its actual medication as a Course.
    if (built && !completedValence && primaryAmount?.unit && !prefix && primaryAmount.end + 1 < end &&
        built.frame.args.length === 2) {
      const at = primaryAmount.end, [first, second] = built.frame.args;
      const amount = first.role === AdviceArgumentRole.Amount ? first : second, object = amount === first ? second : first;
      const governor = key(parts[at]), course = amount.role === AdviceArgumentRole.Amount && amount.quantity &&
        amount.span?.end === parts[at - 1].sourceEnd && unresolvedObjectArgument(object) && !object.components?.length &&
        object.span?.start === parts[at + 1].sourceStart && object.span.end === parts[end - 1].sourceEnd
        ? elapsedDurationNominalAt(parts, at, end, governor) : undefined;
      if (object.relation && course?.span.end === end && resolveActionRelationSurface(governor, ["temporal"]) === object.relation &&
          !licensesAdministrationDuration(definition, governor, course.synsem.head.schedule?.durationUnit) &&
          !completeConcept(at + 1, end) && !completeConcept(at, end)) {
        const measured = buildActionFrame(parts, start, at, argumentStart, sourceText, 0, 0, options,
          undefined, measuredReference, undefined, undefined, match, routeEndAt);
        if (measured?.frame.args.length === 1 && measured.frame.args[0].role === AdviceArgumentRole.Amount &&
            measured.frame.args[0].span?.end === parts[at - 1].sourceEnd) {
          built = measured;
          end = at;
        }
      }
    }
    if (indicatedAmount && !completedValence && indicatedAmount.end < end &&
        !built?.frame.args.some(arg => arg.role !== AdviceArgumentRole.Amount &&
          hasAdviceArgumentFacts(arg.role === AdviceArgumentRole.Time ? { ...arg, relation: undefined } : arg))) {
      built = indicatedAmount.complete;
      end = indicatedAmount.end;
    }
    if (!built) continue;
    // Only the bare procedural noun may receive the task label.
    // An explicit provider nominal wins, including its own translations.
    if (repeatedNoun?.labels) {
      const noun = built.frame.args[0];
      if (noun?.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(noun) &&
          noun.span?.start === parts[argumentStart].sourceStart && noun.span.end === parts[repeatedNoun.end - 1].sourceEnd)
        built.frame.args[0] = { ...noun, i18n: withMedicationSourceI18n(noun.text, repeatedNoun.labels) };
    }
    if (referenceCadence && measuredReference && built.frame.args.indexOf(measuredReference) >= 0)
      built.frame.args.push(referenceCadence);
    const candidates: Array<NonNullable<typeof built> & {
      indicatedSite?: AdviceArgument;
      unresolvedCoordinationTail?: HpsgInstructionDirective["unresolvedCoordinationTail"];
      directObjectCoordinations?: HpsgInstructionDirective["directObjectCoordinations"];
    }> = governedNominal && governedNominal.frame.span.end > built.frame.span.end
      ? [built, governedNominal] : [built];
    // A lexical reference can also be the numeric head of an already
    // selected local cadence (and its own Site). Offer the same preceding
    // Action's exact local arguments to the registered Before/After Event
    // without preferring it to the longer authored Activity here.
    if (!wholeNominal && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
        definition.procedural && !primaryAmount?.unit) {
      const args = built.frame.args, reference = args[args.length - 1];
      if ((reference?.role === AdviceArgumentRole.Activity || reference?.role === AdviceArgumentRole.Time) &&
          (reference.relation === AdviceRelation.Before || reference.relation === AdviceRelation.After) &&
          reference.span && !reference.quantity && !isClockTimeArgument(reference)) {
        const at = partIndexForAbsoluteSourceStart(parts, reference.span.start, 0);
        const target = at === undefined ? undefined : medicationAmountAt({ tokens: parts, options, limit: end }, at);
        if (at !== undefined && at > argumentStart && target?.unit &&
            parts[target.end - 1].sourceEnd <= reference.span.end) {
          const first = target.end;
          const directSite = getPrimarySiteMeaningCandidate(parts[first]);
          const relation = actionArgumentRelation(key(parts[first]));
          const location = relationHasSemanticClass(relation, "locative") ? first + 1 : first;
          const candidatesAt = directSite ? [first + 1, cadenceBoundary, first] : [cadenceBoundary, first];
          let eligible = false;
          for (const scheduled of candidatesAt) {
            if (scheduled === undefined || scheduled >= parts.length || scheduled < first ||
                reference.span.end > parts[scheduled - 1].sourceEnd ||
                scheduled !== first && !(scheduled === first + 1 && directSite) &&
                !(scheduled > location && siteCodingAt(parts, location, scheduled, options))) continue;
            const cadence = cadenceBoundaryNominalAt({ tokens: parts, options }, scheduled);
            if (!cadence?.schedule.frequency || !cadence.schedule.period ||
                cadence.end !== parts.length && sequenceConnectorEnd(parts, cadence.end) === undefined ||
                completeConcept(at, cadence.end)) continue;
            eligible = true;
            break;
          }
          if (eligible) {
            const local = buildActionFrame(parts, start, at - 1, argumentStart, sourceText, 0, 0,
              options, prefix, undefined, undefined, elapsed, match, routeEndAt);
            if (local && local.frame.args.length + 1 === args.length &&
                local.frame.span.end === parts[at - 2].sourceEnd &&
                local.frame.args.every((argument, index) => equalStructuredValues(argument, args[index]))) candidates.push(local);
          }
        }
      }
    }
    if (localTimeBeforeAdjunct && end === governedTime.end) {
      const local = buildActionFrame(parts, start, argumentStart, argumentStart, sourceText, 0, 0,
        options, prefix, undefined, undefined, undefined, match, routeEndAt);
      if (local && !local.frame.args.length) candidates.push(local);
    }
    // A following independent measure can select the competing verbal head.
    // It cannot prevent this head from closing its already complete nominal.
    if (measuredProductNominal && built.frame.span.end !== measuredProductNominal.frame.span.end &&
        governedNominal?.frame.span.end !== measuredProductNominal.frame.span.end) candidates.push(measuredProductNominal);
    // Retain the source Method and Amount if the initial native Time
    // actually has a compatible adjacent named qualifier. A separate
    // conjunct or an inherited Time is not evidence for this extra view.
    if (primaryAmount?.unit && !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
        built.frame.span.end > parts[primaryAmount.end - 1].sourceEnd && primaryAmount.end < end &&
        (CLOCK_LEAD_TOKENS.has(key(parts[primaryAmount.end])) ||
          relationHasGrammarFeature(actionArgumentRelation(key(parts[primaryAmount.end])), "timeComplement"))) {
      let previous: AdviceArgument | undefined, qualifiedTime = false;
      for (const nextArgument of built.frame.args) {
        if (nextArgument.role !== AdviceArgumentRole.Time || !nextArgument.span ||
            nextArgument.span.start < parts[primaryAmount.end].sourceEnd) continue;
        const initial = previous;
        previous = nextArgument;
        if (!initial?.span || initial.span.end > nextArgument.span.start) continue;
        const first = partIndexForAbsoluteSourceStart(parts, initial.span.start, 0);
        const last = first === undefined ? undefined : partIndexAfterAbsoluteSourceEnd(parts, initial.span.end, 0, first);
        const next = partIndexForAbsoluteSourceStart(parts, nextArgument.span.start, 0);
        const clock = isClockTimeArgument(initial) ? initial : isClockTimeArgument(nextArgument) ? nextArgument : undefined;
        const daypart = clock === initial ? nextArgument : initial;
        const domain = daypart.normalized && DOSE_TARGET_DAYPART_CLOCK_RANGES.get(daypart.normalized as EventTiming);
        if (!domain || !clock || !clockHourInRange(Number(clock.normalized.slice(0, 2)), domain) ||
            last === undefined || next === undefined || last !== next &&
            (last + 1 !== next || !relationHasGrammarFeature(actionArgumentRelation(key(parts[last])), "timeComplement"))) continue;
        qualifiedTime = true;
        break;
      }
      // A wider lexical Action can already have folded the qualifier into
      // the Clock, so its Time arguments need not show both original
      // daughters. Observe the exact adjacent original Event there too.
      if (!qualifiedTime) for (const arg of built.frame.args) {
        if (!isClockTimeArgument(arg) || !arg.span) continue;
        let at = partIndexAfterAbsoluteSourceEnd(parts, arg.span.end, 0, primaryAmount.end);
        if (at === undefined || at >= end) continue;
        if (relationHasGrammarFeature(actionArgumentRelation(key(parts[at])), "timeComplement")) at++;
        while (at < end && EVENT_ARTICLE_TOKENS.has(key(parts[at]))) at++;
        const event = eventTimingExpressionAt(parts, at);
        const domain = event && DOSE_TARGET_DAYPART_CLOCK_RANGES.get(event.timing);
        if (domain && parts[at + event!.length - 1]?.sourceEnd <= built.frame.span.end &&
            clockHourInRange(Number(arg.normalized.slice(0, 2)), domain)) {
          qualifiedTime = true;
          break;
        }
      }
      if (qualifiedTime) {
        const local = buildActionFrame(parts, start, primaryAmount.end, argumentStart, sourceText,
          0, 0, options, prefix, measuredReference, undefined, undefined, match, routeEndAt);
        if (local?.frame.span.end === parts[primaryAmount.end - 1].sourceEnd && local.frame.args.length === 1 &&
            local.frame.args[0].role === AdviceArgumentRole.Amount &&
            local.frame.args[0].quantity?.unit === primaryAmount.unit) candidates.push(local);
      }
    }
    let shorterResult: AdviceFrame | undefined;
    if (alternativeResultEnd !== undefined && alternativeResultEnd < end) {
      const alternative = buildActionFrame(parts, start, alternativeResultEnd, argumentStart, sourceText,
        0, 0, options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
      if (alternative && alternative.frame.span.end < built.frame.span.end) {
        shorterResult = alternative.frame;
        candidates.push(alternative);
      }
    }
    function closedMeasuredTimePrefix(boundary: number, timeBoundary: number, sharedCourse = false,
      selectedCourse?: { start: number; end: number }) {
      if (!primaryAmount?.unit) return;
      const local = buildActionFrame(parts, start, boundary, argumentStart, sourceText,
        0, 0, options, prefix, measuredReference, undefined, elapsed, match, routeEndAt);
      const amountEnd = parts[primaryAmount.end - 1].sourceEnd;
      const timeEnd = parts[timeBoundary - 1].sourceEnd;
      if (local?.frame.span.end !== parts[boundary - 1].sourceEnd) return;
      let measured = false, closedTime = false, closedSite = false, closedCourse = false;
      let firstTimeEnd: number | undefined, independentlySelectedTimeList = false;
      // The full chart already has separate ports for selected Time choices.
      // A lexical Time extent is not proof that a choice inside it closed:
      // the frame can carry the original words while neither value was read.
      for (const arg of local.frame.args) {
        if (arg.role === AdviceArgumentRole.Amount && arg.quantity?.unit === primaryAmount.unit &&
            arg.span?.end === amountEnd) measured = true;
        if (selectedCourse && arg.span) {
          if (arg.role === AdviceArgumentRole.Site && arg.coding?.code && arg.span.end <= parts[selectedCourse.start].sourceStart)
            closedSite = true;
          else if (arg.role === AdviceArgumentRole.Duration && arg.quantity?.unit &&
              arg.span.start === parts[selectedCourse.start].sourceStart && arg.span.end === parts[selectedCourse.end - 1].sourceEnd)
            closedCourse = true;
        }
        if (arg.role !== AdviceArgumentRole.Time || !arg.span || arg.span.end > timeEnd) continue;
        if (firstTimeEnd === undefined) firstTimeEnd = arg.span.end;
        else if (firstTimeEnd !== arg.span.end) independentlySelectedTimeList = true;
        if (arg.span.end !== timeEnd) continue;
        closedTime = true;
        if (arg.clockAlternatives?.length || arg.relationAlternatives?.length) return;
        let first = timeBoundary - 1;
        while (first >= primaryAmount.end && parts[first].sourceStart >= arg.span.start) {
          if (coordinationConnectorKind(key(parts[first])) === "disjunction") return;
          first--;
        }
        // A separately typed Calendar is already a complete receiving
        // operand of the multi-member graph. Do not offer a second,
        // unqualified Time prefix that would hide its Calendar port.
        if (sharedCourse && parts[first + 1].sourceStart === arg.span.start &&
            weekdayNominalAt({ tokens: parts, options, limit: timeBoundary }, first + 1)?.end === timeBoundary) return;
      }
      // One Time already has the ordinary measured-member port. Publish
      // an additional shared-Course reading only when the first member owns
      // sibling Time daughters that otherwise disappear into its wider source.
      // A real local Site + Course can close the same measured Method
      // without a clock. Keep the original longer reading; the native
      // coordination still decides whether the later cadence is shared.
      return measured && (closedTime && (!sharedCourse || independentlySelectedTimeList) || closedSite && closedCourse)
        ? local : undefined;
    }
    // The extra lexical reading has a concrete receiving Course requirement.
    // A bare pair can already use the original native Amount and Time roles.
    if (!measuredTimeBeforeEllipsis) {
      const peer = sharedClockMember;
      let displacedTime: ReturnType<typeof buildActionFrame>;
      const stop = peer?.stop ?? coordinatedTimeEnd;
      if (stop !== undefined) {
        const marker = parts[stop].sourceStart;
        const nextEnd = peer ? parts[peer.amountEnd - 1].sourceEnd : parts[stop + 1].sourceEnd;
        // An opaque nominal that crosses coordination does not invalidate
        // an independently complete Time before it. Keep both lexical
        // readings; the following words do not thereby acquire an Amount.
        for (const argument of built.frame.args) {
          if (!argument.span || argument.role !== AdviceArgumentRole.Object ||
              argument.span.start >= marker || argument.span.end < nextEnd ||
              !peer && (!unresolvedObjectArgument(argument) || argument.components?.length)) continue;
          const local = closedMeasuredTimePrefix(stop, stop);
          if (local?.frame.args.some(isClockTimeArgument)) displacedTime = local;
          break;
        }
      }
      let localCalendar: ReturnType<typeof buildActionFrame>;
      if (peer && !positionedCalendarMember) {
        // The original lexical Time arguments may already be correct even
        // when the separately selected Day belongs to this measured member.
        // Retain the exact open extent of that signed Day, rather than
        // attributing the next Amount's calendar to the first Action.
        const marker = parts[peer.stop].sourceStart;
        let clockEnd: number | undefined;
        for (const value of built.frame.args) {
          if (isClockTimeArgument(value) && value.span && value.span.end <= marker &&
              (clockEnd === undefined || clockEnd < value.span.end)) clockEnd = value.span.end;
        }
        const edge = clockEnd === undefined ? undefined : partIndexAfterAbsoluteSourceEnd(parts, clockEnd, 0, primaryAmount!.end);
        if (edge !== undefined && closedWeekdayAdjunct({ tokens: parts, options }, edge, peer.stop))
          localCalendar = closedMeasuredTimePrefix(peer.stop, edge);
      }
      const local = positionedCalendarMember ?? localCalendar ?? displacedTime ??
        (sharedCourseSelected && sharedClockMember && parts[sharedClockMember.stop - 1].sourceEnd < built.frame.span.end
          ? closedMeasuredTimePrefix(sharedClockMember.stop, sharedClockMember.stop, true) : undefined);
      if (local && local.frame.span.end < built.frame.span.end) {
        // The same original Amount can keep every local Time under its
        // existing lexical owner, even if that owner's extent also contains
        // the shared trailing Course. Do not manufacture a second Amount
        // receipt unless the wider source actually lost a local argument.
        const argumentInterval = (arg: AdviceArgument, span: TextRange) =>
          arg.role + ":" + span.start + ":" + span.end;
        const remaining = new Map<string, AdviceArgument>();
        let distinctLocalRead = false;
        for (const arg of local.frame.args) {
          if (!arg.span) { distinctLocalRead = true; break; }
          const key = argumentInterval(arg, arg.span);
          const prior = remaining.get(key);
          if (prior && !equalStructuredValues(prior, arg)) { distinctLocalRead = true; break; }
          remaining.set(key, arg);
        }
        if (!distinctLocalRead) for (const arg of built.frame.args) {
          if (!arg.span) continue;
          const key = argumentInterval(arg, arg.span), selected = remaining.get(key);
          if (selected && equalStructuredValues(selected, arg)) remaining.delete(key);
        }
        if (local === localCalendar || distinctLocalRead || remaining.size) measuredTimeBeforeEllipsis = local;
      }
    }
    if (measuredTimeBeforeEllipsis && measuredTimeBeforeEllipsis.frame.span.end < built.frame.span.end)
      candidates.push(measuredTimeBeforeEllipsis);
    if (elapsedRepeatCandidate && elapsedRepeatCandidate.frame.span.end < built.frame.span.end)
      candidates.push(elapsedRepeatCandidate);
    if (measuredAccompaniment && measuredAccompaniment.end < end) {
      const { start: from, end: to } = measuredAccompaniment;
      const { frame } = built, { args } = frame;
      const event = args[0], whole = args[1], measure = args[args.length - 1];
      if (event?.role === AdviceArgumentRole.Time && whole?.relation === AdviceRelation.With &&
          whole.span?.start === parts[from].sourceStart && whole.span.end > parts[to - 1].sourceEnd &&
          measure?.role === AdviceArgumentRole.Amount && measure.quantity?.unit &&
          measure.span && event.span && measure.span.end <= event.span.start &&
          registeredArgumentEnd(parts, from, end, sourceText, options) === from &&
          registeredArgumentEnd(parts, measuredAccompaniment.amount, end, sourceText, options) === measuredAccompaniment.amount) {
        const times = timeArgumentsFromParts(parts, from, to, sourceText, 0, whole.relation, to, options, false, true);
        if (times?.length === 1 && times[0].role === AdviceArgumentRole.Time && times[0].normalized &&
            times[0].span?.end === parts[to - 1].sourceEnd) {
          const span = rangeFor(parts, start, to, 0);
          const local = [event, times[0], measure];
          candidates.push({ frame: { ...frame, span, args: local, sourceText: sourceText.slice(span.start, span.end),
            relation: undefined, predicate: { ...frame.predicate,
              semanticComponents: medicationInstructionActionSemanticComponentsForArgs(definition, local) } } });
        }
      }
    }
    const opaqueObject = built.frame.args[0];
    // A measured head can close before a registered alternative marker
    // absorbed by an opaque Object. A typed relation (e.g. an Event lead)
    // remains on the shorter daughter. Never split a known nominal.
    const positive = primaryAmount && prefix?.polarity !== AdvicePolarity.Negate &&
      primaryAmount.end < end && definitionCanRepresentPrimaryAdministration(definition);
    if ((negativeAlternativeStarts || positive) && opaqueObject?.role === AdviceArgumentRole.Object &&
        !hasAdviceArgumentFacts(positive && opaqueObject.relation
          ? { ...opaqueObject, relation: undefined } : opaqueObject)) {
      const offerShortHead = (boundary: number) => {
        if (boundary >= end) return;
        const alternative = buildActionFrame(parts, start, boundary, argumentStart, sourceText, 0, 0,
          options, prefix, undefined, undefined, elapsed, match);
        if (alternative) candidates.push(alternative);
      };
      let alternatives = negativeAlternativeStarts;
      if (positive) {
        // Keep the complete opaque nominal as a rival. Its unspecialized
        // locative Object need not consume an independently selected exact
        // symptom-onset phrase following the original measured Amount.
        if (opaqueObject.relation && !wholeNominal && opaqueObject.span?.end === parts[end - 1].sourceEnd) {
          const onset = selectedSymptomOnset(parts, primaryAmount.end, end, sourceText, options);
          if (onset && onset.tokens[onset.tokens.length - 1] === parts[end - 1] &&
              onset.reasonTokens[0].sourceStart === opaqueObject.span.start) offerShortHead(primaryAmount.end);
        }
        const cue = medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(sourceText))
          .boundaries.alternative;
        // Search only this actual argument, starting after its complete Amount.
        // The complete reading remains available to the chart as well.
        const from = parts[primaryAmount.end - 1].sourceEnd;
        const match = cue.exec(sourceText.slice(from, parts[end - 1].sourceEnd));
        if (match) {
          const start = from + match.index;
          for (let cursor = primaryAmount.end; cursor < end; cursor++) {
            const token = parts[cursor];
            if (token.sourceStart < start) continue;
            if (token.sourceEnd <= start + match[0].length) alternatives = [cursor];
            break;
          }
        }
      }
      for (const boundary of alternatives ?? []) offerShortHead(boundary);
    }
    const directObjectCategory = definition.argumentParserConfig?.directObjectCategory;
    let directObjectCoordinations: HpsgInstructionDirective["directObjectCoordinations"];
    // A complete registered Object can end before a coordinator plus an actual
    // measured nominal. Offer that lexical constituent without withdrawing the
    // longer opaque Object; the chart still selects the following Amount's owner.
    if (!wholeNominal && opaqueObject?.role === AdviceArgumentRole.Object && !hasAdviceArgumentFacts(opaqueObject)) {
      for (let boundary = argumentStart + 1; boundary < end; boundary++) {
        // A registered direct Site can precede a separate indication.
        // At a cadence boundary both readings compete. A complete
        // indication before a measured successor excludes the opaque
        // Object only if its entire extent is accounted for.
        if (definition.argumentParser === "site-relation" &&
            !prefix?.modality && prefix?.polarity !== AdvicePolarity.Negate &&
            match.separableParticleIndex === undefined &&
            !PRN_STANDALONE_REASON_LEADS.has(key(parts[boundary])) &&
            isExplicitPrnClauseLead(parts, boundary)) {
          const next = heads[end + 1];
          const offerSiteAlternative = definition.procedural &&
            !options?.siteCodeResolvers && !options?.siteCodeSuggestionResolvers &&
            !options?.prnReasonResolvers && !options?.prnReasonSuggestionResolvers &&
            completeSiteIndication(parts, argumentStart, boundary, end, sourceText, options);
          if (offerSiteAlternative || (cadenceBoundary === end ? !primary : definition.procedural && next && !next.prefix &&
              !options?.siteCodeResolvers && !options?.siteCodeSuggestionResolvers &&
              !options?.prnReasonResolvers && !options?.prnReasonSuggestionResolvers &&
              actionAtDirectiveBoundary(parts, end + 1) &&
              definitionCanRepresentPrimaryAdministration(next.match.definition) &&
              explicitDoseLexicalEnd(parts, next.argumentStart, options) !== undefined &&
              completeSiteIndication(parts, argumentStart, boundary, end, sourceText, options))) {
            const candidate = buildActionFrame(parts, start, boundary, argumentStart, sourceText, 0, 0,
              options, prefix, undefined, undefined, undefined, match, routeEndAt);
            const site = candidate?.frame.args[0];
            if (candidate && candidate.frame.args.length === 1 && site?.role === AdviceArgumentRole.Site &&
                !site.relation && (site.conceptId || site.coding?.code) &&
                candidate.frame.span.end === parts[boundary - 1].sourceEnd &&
                site.text === sourceFor(parts, argumentStart, boundary, sourceText)) {
              if (cadenceBoundary === end) candidates.push(candidate);
              // A dual-use Method has selected a direct Site before
              // this indication. Retain that very argument so a
              // locative or a different Method keeps its own scope.
              else if (next && !next.prefix && !options?.siteCodeResolvers &&
                  !options?.siteCodeSuggestionResolvers && !options?.prnReasonResolvers &&
                  !options?.prnReasonSuggestionResolvers && actionAtDirectiveBoundary(parts, end + 1) &&
                  definitionCanRepresentPrimaryAdministration(next.match.definition) &&
                  explicitDoseLexicalEnd(parts, next.argumentStart, options) !== undefined &&
                  completeSiteIndication(parts, argumentStart, boundary, end, sourceText, options))
                candidates[0] = primary ? { ...candidate, indicatedSite: site } : candidate;
              else if (offerSiteAlternative) {
                const argument = site.span ? site : { ...site, span: rangeFor(parts, argumentStart, boundary, 0) };
                signedLocalIndicationAlternative.set(built.frame, { ...candidate.frame, args: [argument] });
              }
            }
          }
        }
        if (!ACTION_COORDINATION_CONNECTORS.has(key(parts[boundary])) ||
            match.separableParticleIndex !== undefined && match.separableParticleIndex >= boundary) continue;
        const amount = medicationAmountAt({ tokens: parts, options, limit: end }, boundary + 1);
        if (!amount?.unit) {
          // Retain the intrinsic operands of a still-unresolved direct nominal.
          // A later actual directive mother, not this lexical head, owns scope.
          const coordination = coordinationConnectorKind(key(parts[boundary]));
          let nominalEnd = end;
          while (nominalEnd > boundary && opaqueObject.span &&
              parts[nominalEnd - 1].sourceEnd > opaqueObject.span.end) nominalEnd--;
          if (coordination !== "unknown" && opaqueObject.span && boundary + 1 < nominalEnd &&
              parts[argumentStart].sourceStart === opaqueObject.span.start &&
              parts[nominalEnd - 1].sourceEnd === opaqueObject.span.end) {
            const left = argumentFromParts(parts, argumentStart, boundary, sourceText, undefined, options);
            const right = argumentFromParts(parts, boundary + 1, nominalEnd, sourceText, undefined, options);
            // A registered reference is a complete authored operand, not a
            // proof that it and the following unknown words form one Object.
            const reference = left && registeredMedicationMaterialReference(left);
            if (left && (hasAdviceArgumentFacts(left) || reference) && right?.role === AdviceArgumentRole.Object &&
                !hasAdviceArgumentFacts(right)) {
              const opaque = { ...right, span: rangeFor(parts, boundary + 1, nominalEnd, 0) };
              const wholeOperand: NonNullable<HpsgInstructionDirective["directObjectCoordinations"]>[number] = {
                argument: opaqueObject,
                left: { ...left, span: rangeFor(parts, argumentStart, boundary, 0) },
                right: opaque, coordination, sourceRange: rangeFor(parts, boundary, boundary + 1, 0)
              };
              if (!reference) directObjectCoordinations = [...(directObjectCoordinations ?? []), wholeOperand];
              // A single complete nominal also licenses the head before this
              // actual coordinator. Its opaque right daughter remains separate;
              // an already compound Object keeps its own internal coordination.
              // Effect predicates select the complete effect nominal. A partly
              // unknown member cannot become a separate coordinated command
              // under that predicate's modality or polarity.
              if (definition.semanticClass !== "effect" && !hasMultipleAdviceArgumentHeads(left)) {
                let completeEnd = boundary;
                while (completeEnd > argumentStart && key(parts[completeEnd - 1]) === ",") completeEnd--;
                const complete = buildActionFrame(parts, start, completeEnd, argumentStart, sourceText, 0, 0,
                  options, prefix, undefined, undefined, undefined, match);
                const operand = complete?.frame.args[0];
                if (complete && complete.frame.args.length === 1 && operand &&
                    (hasAdviceArgumentFacts(operand) || reference && registeredMedicationMaterialReference(operand)) &&
                    (!operand.span || operand.span.start === parts[argumentStart].sourceStart &&
                      operand.span.end === parts[completeEnd - 1].sourceEnd)) {
                  // Registered nominal facts may not carry a source range. This
                  // actual bounded argument construction supplies that ownership.
                  const frame = operand.span ? complete.frame : { ...complete.frame,
                    args: [{ ...operand, span: rangeFor(parts, argumentStart, completeEnd, 0) }] };
                  const nominalRight = (coordinatedNominalStarts?.indexOf(boundary + 1) ?? -1) >= 0 ||
                    boundary + 2 < nominalEnd && INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[boundary + 1]));
                  if (!nominalRight && coordinatedProhibitionAt(parts, boundary + 1, nominalEnd))
                    wholeOperand.signedPeer = true;
                  candidates.push({ ...complete, frame,
                    // Keep the actual right operand in the selected Object when
                    // its article or the governing valence licensed a nominal.
                    // A measure inside a registered Activity can make the whole
                    // span opaque without releasing that Activity from scope.
                    ...(nominalRight && !reference
                      ? { directObjectCoordinations: [{
                        argument: opaqueObject, left: frame.args[0], right: opaque, coordination,
                        sourceRange: rangeFor(parts, boundary, boundary + 1, 0)
                      }] } : {}),
                    unresolvedCoordinationTail: {
                      argument: opaque, coordination, sourceRange: rangeFor(parts, completeEnd, nominalEnd, 0)
                    } });
                }
              }
            }
          }
          continue;
        }
        const nominal = resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, boundary), options);
        if (nominal?.role !== AdviceArgumentRole.Object) continue;
        const candidate = buildActionFrame(parts, start, boundary, argumentStart, sourceText, 0, 0,
          options, prefix, undefined, undefined, undefined, match);
        const argument = candidate?.frame.args[0];
        if (candidate && candidate.frame.args.length === 1 && argument?.role === AdviceArgumentRole.Object &&
            argument.conceptId === nominal.code && candidate.frame.span.end === parts[boundary - 1].sourceEnd) {
          candidates.push(candidate);
          // A declared nominal selection retains the actual coordinated operands.
          // Whole registered Objects and incompletely classified recipient text
          // keep their existing reading; no neighboring clause is selected here.
          const coordination = coordinationConnectorKind(key(parts[boundary]));
          if (directObjectCategory && coordination !== "unknown" && opaqueObject.span &&
              argument.span?.start === opaqueObject.span.start &&
              parts[amount.end - 1].sourceEnd === opaqueObject.span.end) {
            const measured = parseQuantityArgument(parts, boundary + 1, amount.end, sourceText, 0, options);
            if (measured?.quantity?.unit && measured.span?.start === parts[boundary + 1].sourceStart &&
                measured.span.end === opaqueObject.span.end)
              directObjectCoordinations = [...(directObjectCoordinations ?? []), {
                argument: opaqueObject, left: argument, right: measured, coordination,
                sourceRange: rangeFor(parts, boundary, boundary + 1, 0)
              }];
          }
        }
      }
    }
    const activityForm = actionActivityForm(parts, actionStart, argumentStart, definition, options);
    const requiredPolarity = definition.argumentParserConfig?.requiredDirectivePolarity;
    const directObjectRole = definition.argumentParserConfig?.directObjectRole;
    for (const { frame, pendingEvent, accompanimentAmounts, indicatedSite, directDoseNominal, rateMaterial, possibleRepeatAmount: nested,
      unresolvedCoordinationTail: nominalTail, directObjectCoordinations: nominalOperands } of candidates) {
      const modifier = prefix?.preposedModifier;
      const prefixMethodManner = modifier?.argument.role === AdviceArgumentRole.Manner &&
        modifier.argument.conceptId && (definition.methodBoundMannerConcepts?.indexOf(modifier.argument.conceptId) ?? -1) >= 0 &&
        frame.args.find(argument => argument.role === AdviceArgumentRole.Manner && !argument.relation &&
          argument.conceptId === modifier.argument.conceptId &&
          argument.span?.start === parts[modifier.index].sourceStart && argument.span.end === parts[modifier.index].sourceEnd);
      const possibleRepeatAmount = definition.semanticClass === "repeat" && definition.acceptsAmount !== false &&
        !directObjectRole && !directObjectCategory
        ? nested ?? possibleMeasuredRepeatObject(frame, parts, argumentStart, sourceText, options) : undefined;
      if (rateMaterial) materialsAtQuantityBoundary.set(frame, rateMaterial);
      registerIntrinsicActionDirective(frame, {
        ...(pendingEvent ? { pendingEvent } : {}),
        ...(pendingCalendar && frame === built.frame && governedNominal &&
          governedNominal.frame.span.end > frame.span.end ? { pendingCalendar } : {}),
        ...(possibleRepeatAmount ? { possibleRepeatAmount } : {}),
        ...(indicatedSite ? { indicatedSite } : {}),
        head: { start: parts[actionStart].sourceStart, end: parts[argumentStart - 1].sourceEnd },
        ...(prefixMethodManner ? { prefixMethodManner } : {}),
        ...(prefix?.explicitDirective || definition.semanticClass === "avoidance" ? { explicit: true as const } : {}),
        ...(prefix?.requiresCoordination ? { dependent: true as const } : {}),
        ...(definition.safetyScopeTarget ? { safetyScopeTarget: true as const } : {}),
        ...(activityForm ? { activityForm } : {}),
        ...(definition.argumentParserConfig?.implicitComplement ? { implicitComplement: true as const } : {}),
        ...(requiredPolarity ? { requiredPolarity } : {}),
        ...(directObjectRole ? { directObjectRole } : {}),
        ...(directObjectCategory ? { directObjectCategory } : {}),
        ...(directDoseNominal ? { directDoseNominal } : {}),
        ...(preparedMedium && frame === built.frame ? { preparedMedium } : {}),
        ...(terminalMethodManner && governedNominal && governedNominal.frame.span.end > built.frame.span.end &&
          (frame === built.frame || frame === governedNominal.frame) ? { terminalMethodManner } : {}),
        ...(nominalOperands ? { directObjectCoordinations: nominalOperands }
          : frame === built.frame && directObjectCoordinations ? { directObjectCoordinations } : {}),
        ...(nominalTail ? { unresolvedCoordinationTail: nominalTail }
          : frame === built.frame && unresolvedCoordinationTail ? { unresolvedCoordinationTail } : {}),
        ...(accompanimentAmounts ? { accompanimentAmounts } : {})
      });
      if (frame === measuredProductNominal?.frame && built.frame.span.end < frame.span.end)
        (measuredPurposeReadings ??= new Map()).set(built.frame, frames.length);
      if (shorterResult && frame === built.frame) (widerResults ??= new Map()).set(shorterResult, frames.length);
      frames.push(frame);
      // A bare verb in the complement of WITH may instead be part of its
      // material nominal. Keep the elapsed argument available to either head.
      if (start > 0 && !prefix && definition.procedural && frame.args.length >= 2 &&
          actionArgumentRelation(key(parts[start - 1])) === AdviceRelation.With) {
        const elapsed = frame.args.find(argument => argument.role === AdviceArgumentRole.Duration &&
          argument.relation === AdviceRelation.For && argument.span && argument.quantity &&
          (argument.quantity.unit === FhirPeriodUnit.Second || argument.quantity.unit === FhirPeriodUnit.Minute ||
           argument.quantity.unit === FhirPeriodUnit.Hour));
        if (elapsed) (governedElapsedNominals ??= new Map()).set(frame, elapsed);
      }
      if (preparationCadence && frame === (governedNominal ?? built).frame)
        (interleavedCadences ??= new Map()).set(frame, preparationCadence);
      if (elapsed && frame.args.indexOf(elapsed.duration) >= 0)
        (interleavedCadences ??= new Map()).set(frame, elapsed.cadence);
    }
  }
  return { frames, interleavedCadences, governedElapsedNominals, widerResults, measuredPurposeReadings };
}
