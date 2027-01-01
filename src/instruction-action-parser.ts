import { registeredNominalLabel } from "./locale-realization";
import { treatmentRelativePeriodStartAt } from "./hpsg/rules/timing-rules";
import type { CanonicalSourceSpan } from "./types";
import { parseMedicationDateListAt } from "./date-interpretation";
import { medicationConditionLexicalFeatures, medicationGuardLeadLexeme } from "./medication-condition";
import { elapsedDurationInUnit, eventRelativeTimeAt, courseContinuationDurationAt, compactFrequencyParts, doseComparatorNumberAt, DOSE_COMPARATOR_PREFIXES, MAXIMUM_COUNT_LEAD_FIRST_TOKENS } from "./hpsg/lexical-classes";
import { codingSystemWithSnomedDefault } from "./snomed";
import { sharedNegativeActionGroupStart, composeCoordinatedActionDirective, composePreposedContactTheme, licensesPreposedContactTheme } from "./hpsg/constructions";
import { boundAdviceMaterialReferenceArguments, classifyArgument, resolveRegisteredAdditionalInstruction, resolveAdviceMannerModifier, resolveAdviceNominalArgument, resolveCompoundAdviceNominalEndingAt, resolveCompoundAdviceNominalAt } from "./advice";
import {
  isBodySiteNominalModifier, bodySiteModifierNominalAt, bodySiteModifierHasLocativeGovernor,
  formBodySiteRestriction,
  realizeBodySiteRestriction,
  resolveBodySitePhrase,
  resolveBodySiteRestrictionPredicate
} from "./body-site-grammar";
import { BODY_SITE_SOURCE_LEAD_PREFIXES, stripBodySiteSourceLead } from "./body-site-context-terminology";
import { dottedDoseUnitAt, lexInput } from "./lexer/lex";
import { LexKind } from "./lexer/token-types";
import { getPrimarySiteMeaningCandidate, hasRouteMeaning } from "./lexer/meaning";
import { normalizeUnit } from "./unit-lexicon";
import { measuredClockShiftSeconds } from "./timing-summary";
import { productRouteHint } from "./hpsg/rules/product-route";
import { explicitDoseLexicalEnd, impliedSingleDoseAt, actionRouteEnd } from "./hpsg/rules/core-rules";
import { type QuantityLexicalContext, quantityTokenAvailable, hasPrecedingMedicationAmount } from "./hpsg/quantity-lexicon";
import {
  additionalOccurrenceAt, markedOccurrenceAt, cadenceNominalEnd, courseStartNominalAt,
  courseEndNominalAt, countFrequencyNominalAt, timingAbbreviationAt, durationNominalAt,
  eventOffsetQuantityAt, eventOffsetMinutes, maximumOccurrenceAt, weekdayNominalAt,
  relatedEventTimingExpression, measuredActionEventEnd, semanticActivityWindowAt
} from "./hpsg/rules/timing-rules";
import { EVENT_TIMING_TOKENS, PRODUCT_FORM_HINTS, WORD_FREQUENCIES } from "./maps";
import { eventTimingExpressionAt, qualifiedMealStateNominalEnd, isExplicitPrnClauseLead, isMedicationDoseSlotNominal, medicationDoseSlotNominalEnd, resolveEventTimingExpression, MAX_EVENT_TIMING_EXPRESSION_PARTS, type MedicationDoseSlotEventSelection } from "./event-timing-expression";
import {
  maximumDosePerPeriodAt,
  maximumCountLeadAt,
  clinicalDurationAt,
  immediateTreatmentOriginAt,
  normalizeTokenLower,
  activityEventNominalAt,
  medicationAmountAt,
  compoundDoseUnitAt,
  doseNumberValue,
  doseUnitIndexAfter,
  parseClockToken,
  isPunctuation,
  plainClinicalNumberAt
} from "./hpsg/rule-context";
import { isPatientStatePhrase, resolveSymptomDefinition } from "./symptom-terminology";
import { isMedicationAdministrationMethod, resolveCompoundMedicationMethod } from "./hpsg/method-lexicon";
import { baseLanguageTag, composeLocalizedRecords, localizedValue } from "./localization";
import { inferMedicationLocale, medicationSourceLocale, shouldJoinAdjacentSourceTokens, withMedicationSourceI18n } from "./locale-detection";
import { pluralizeBodySiteText, getInstructionActionLocaleAdapter, registeredInstructionActionLocaleAdapters, quantityOnlyInstructionArgument } from "./instruction-action-locale-adapter";
import { joinLocalizedTokens, medicationDoseSlotNominalLabels } from "./locale-realization";
import {
  BODY_SITE_LOCATIVE_RELATION_ALIASES,
  BODY_SITE_LOCATIVE_RELATION_TOKEN_PARTS,
  relationHasGrammarFeature,
  getAdviceRelationCanonicalSetByGrammarFeature,
  relationHasSemanticClass,
  restrictedConditionRelation,
  resolveActionRelationSurface,
  resolveAdviceRelationSurface,
  resolveActionRelationSurfaceByGrammarFeature
} from "./relation-terminology";
import {
  ACTION_COORDINATION_CONNECTORS,
  coordinationConnectorKind,
  parseClockAt,
  isClockListSeparator,
  LIST_SEPARATORS,
  CLOCK_LEAD_TOKENS,
  DURATION_LEAD_TOKENS,
  ACTION_COORDINATION_CONNECTOR_I18N,
  ACTION_DIRECTIVE_PREFIXES,
  directivesStartingWith, directivesEndingWith,
  ACTION_DIRECTIVE_SUBJECTS,
  NEGATIVE_ACTION_DIRECTIVE_LEADS,
  ACTION_SEQUENCE_MARKERS,
  BODY_SITE_ATTRIBUTIVE_MODIFIERS,
  BODY_SITE_PARTITIVE_CONNECTORS,
  AS_NEEDED_LEAD_PHRASES,
  COMPOUND_DOSE_UNITS,
  CONNECTORS,
  COURSE_DURATION_UNITS,
  DOSE_NUMBER_WORDS,
  DOSE_UNIT_CONNECTORS,
  PRODUCT_PURPOSE_MODIFIERS,
  DOSE_TARGET_NOMINAL_MODIFIERS,
  DOSE_TARGET_EVENT_MEMBERS,
  DOSE_TARGET_MERIDIEM_CLOCK_RANGES,
  POST_QUANTITY_MODIFIERS,
  compactDurationParts,
  EVENT_ARTICLE_TOKENS, EVENT_DISTRIBUTIVE_DETERMINERS,
  EVENT_PREPOSITIONS,
  NEXT_DAY_START_LEADS,
  EVENT_OFFSET_ARTICLES,
  EVENT_OFFSET_FRACTIONS,
  INSTRUCTION_DURATION_APPROXIMATION_LEADS,
  INSTRUCTION_START_WORDS,
  INSTRUCTION_NOMINAL_ARTICLES,
  MEASUREMENT_INSTRUMENT_LEADS,
  MEDICATION_OBJECT_FILLERS,
  MEDICATION_OBJECT_MODIFIERS, SUPPLEMENTAL_DOSE_MODIFIERS, OBSERVATION_LEADS, OBSERVATION_HEADS, OBSERVATION_MODIFIERS,
  INSTRUCTION_DURATION_UNITS,
  OCCURRENCE_COUNT_MODIFIERS,
  PRN_LEADS,
  PRN_STANDALONE_REASON_LEADS,
  PRN_CONTEXTUAL_REASON_LEADS,
  MEAL_RELATION_BY_TOKEN,
  RANGE_CONNECTORS,
  doseRangeNumberAt,
  ROUTE_GOVERNORS, ROUTE_SITE_PREPOSITIONS,
  NON_OCULAR_DOSE_UNITS,
  OCULAR_ROUTE_CODES,
  SITE_ANCHORS,
  SITE_RELATIVE_MARKERS,
  methodAuxiliaryVerbsForLocale
} from "./hpsg/lexical-classes";
import {
  EVERY_INTERVAL_TOKENS,
  FREQUENCY_NUMBER_WORDS,
  FREQUENCY_SIMPLE_WORDS,
  followingCourseDurationHeaderAt,
  mapIntervalUnit
} from "./hpsg/timing-lexicon";
import {
  argumentFromConceptDefinition,
  medicationInstructionConceptSpanLimit,
  resolveMedicationInstructionConcept,
  isMedicationDosageFormConcept,
  getMedicationInstructionConcept
} from "./instruction-concept-terminology";
import {
  isMedicationInstructionActivityOnlyAlias,
  isMedicationWithholdingHeadCandidate,
  medicationInstructionActionTypedWithholdingTarget,
  refineMedicationInstructionWithholdingSense,
  getMedicationInstructionAction,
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
  actionPhraseSpan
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
export const SNOMED_SYSTEM = "http://snomed.info/sct";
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

function directivePrefixIsLicensed(
  parts: Lexeme[], start: number, prefix: (typeof ACTION_DIRECTIVE_PREFIXES)[number]
): boolean {
  return !prefix.requiresDirectiveBoundary ||
    actionAtDirectiveBoundary(parts, ACTION_DIRECTIVE_SUBJECTS.has(key(parts[start - 1])) ? start - 1 : start);
}

/** An embedded modal predicate has a prefix but no independent directive
 * boundary. Keep that distinction from an ordinary bare imperative. */
function actionDirectiveLicenseAt(parts: Lexeme[], index: number): boolean | undefined {
  let licensed: boolean | undefined;
  const prefixes = directivesEndingWith(key(parts[index - 1]));
  for (let i = 0; i < prefixes.length; i++) {
    const prefix = prefixes[i];
    const start = index - prefix.parts.length;
    if (start < 0 || !directivePrefixMatches(parts, start, prefix)) continue;
    if (directivePrefixIsLicensed(parts, start, prefix)) return true;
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
  // "if not eating", "if able to swallow": the verb ends a named condition.
  for (let first = index, text = parts[index].original; first > 0 && first > index - 5; ) {
    if (relationHasGrammarFeature(resolveActionRelationSurface(key(parts[first - 1])), "conditionalTail") &&
        isPatientStatePhrase(text)) return true;
    first--;
    text = parts[first].original + (parts[first].sourceEnd === parts[first + 1].sourceStart ? "" : " ") + text;
  }
  if (!isMedicationInstructionActivityOnlyAlias(definition, surface) ||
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
  includeGovernedProcedure = false,
  directivePrefixEnd?: number,
  productComplement = false,
  includeSeparable = true,
  endExclusive = parts.length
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
  const afterSequence = Boolean(previous && ACTION_SEQUENCE_MARKERS.has(key(previous)));
  const maxSpan = actionPhraseSpan(key(current), options, parts, index, endExclusive, afterSequence);
  for (let length = maxSpan; length >= 1; length -= 1) {
    const candidates = actionPhraseCandidates(parts, index, length);
    const map = options?.instructionActionMap;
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
          ? resolveMedicationInstructionSequenceAction(candidate) ?? resolveMedicationInstructionAction(candidate)
          : resolveMedicationInstructionAction(candidate);
      const joined = length === 1 && lexical?.supportVerb && current
        ? resolveCompoundMedicationMethod(current, next, options, productComplement) : undefined;
      // Add selects preparation when a measured ingredient has a second measured medium.
      const ingredientEnd = lexical?.code === "add" && !selected
        ? explicitDoseLexicalEnd(parts, index + length, options, endExclusive) : undefined;
      const prepared = ingredientEnd !== undefined && key(parts[ingredientEnd]) === "to" &&
        explicitDoseLexicalEnd(parts, ingredientEnd + 1, options, endExclusive) !== undefined;
      const definition = joined ?? (prepared ? resolveMedicationInstructionAction("mix", options) : lexical);
      const headLength = joined ? 2 : length;
      if (definition) {
        // The final word of a configured meal can also be an action.
        // Let the same complete nominal own it in every action reader.
        if (options?.instructionConceptMap && headLength === 1 && previous) {
          const first = Math.max(0, index + 1 - medicationInstructionConceptSpanLimit(key(current), options, "end"));
          for (let start = first; start < index; start++) {
            if (qualifiedMealStateNominalEnd(parts, start, options) === index + 1) return undefined;
          }
        }
        // A registered product nominal owns its internal action-like head,
        // matching the existing HPSG method admission for the same words.
        if (!joined && previous && productRouteHint(key(previous) + " " + key(current))) continue;
        const selectedSurface = joined ? key(next) : candidate;
        if (isInstructionConditionActivity(parts, index, definition, selectedSurface)) continue;
        if ((definition.directiveOnlyAliases?.indexOf(normalizeActionSurface(selectedSurface)) ?? -1) >= 0 &&
            !actionAtDirectiveBoundary(parts, index) && !actionDirectiveLicenseAt(parts, index)) continue;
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
            DOSE_UNIT_CONNECTORS.has(key(previous)) && CONNECTORS.has(key(previous)) ||
            instructionQuantityUnitAt(parts, index - 1, index, options) &&
              hasPrecedingMedicationAmount({ tokens: parts, options }, index) ||
            medicationAmountAt({ tokens: parts, options }, index - 1)?.end === index);
          // A verb with mixing valence selects the following material as its
          // argument. It modifies that material only as a registered nominal.
          const materialNominal = nominalQuantity &&
            (nominal?.role === AdviceArgumentRole.Substance || definition.argumentParser !== "mix-substance") &&
            (internalArgument(key(next), next.original, options) ??
              resolveAdviceNominalArgument(key(next), next.original))?.role === AdviceArgumentRole.Substance;
          if (materialNominal || nominal?.role === AdviceArgumentRole.Object ||
              nominal?.role === AdviceArgumentRole.Site ||
              resolveSymptomDefinition(phrase, options?.prnReasonMap, options?.symptomMap)) continue;
        }
        // "after every dressing change", "with a cotton swab": the noun's own head is not a direction.
        if (!joined && previous && !definition.primaryAdministrationHead && index > 1 &&
            /^(?:activity|material|object)$/u.test(
              resolveMedicationInstructionConcept(`${key(previous)} ${key(current)}`, options)?.role ?? "") &&
            (/^(?:each|every|the|an?|clean|new|sterile)$/u.test(key(parts[index - 2])) ||
              resolveActionRelationSurface(key(parts[index - 2])))) continue;
        // "with clean hands": the word describes the hands.
        if (governingRelation === AdviceRelation.With && !joined) continue;
        if (governingRelation && !(includeGovernedProcedure && definition.procedural &&
            relationHasGrammarFeature(governingRelation, "activityFallback"))) {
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
        return separable ?? { definition, length: headLength };
      }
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
  const lookupText = stripBodySiteSourceLead(text) || text;
  const resolved = resolveBodySitePhrase(lookupText, options?.siteCodeMap, {
    bodySiteContext: options?.context?.bodySiteContext,
    allowTerminalModifierInheritance: true
  });
  return argumentFromResolvedSite(resolved, text);
}

/** "Avoid eyes" stays plural; the registered label names one eye. */
function authoredPluralSite(label: string, text: string): string | undefined {
  const head = label.replace(/^the\s+/iu, "").toLowerCase(), authored = text.trim().toLowerCase();
  const noun = authored.replace(/^the\s+/u, "");
  return noun !== head && pluralizeBodySiteText(head).toLowerCase() === noun
    ? (/^the\s/iu.test(label) ? "the " : "") + noun : undefined;
}

function argumentFromResolvedSite(
  resolved: ReturnType<typeof resolveBodySitePhrase>, text: string
): AdviceArgument | undefined {
  if (!resolved || (!resolved.coding && !resolved.definition && !resolved.siteI18n)) return undefined;
  return {
    role: AdviceArgumentRole.Site,
    text,
    normalized: resolved.canonical,
    conceptId: resolved.canonical,
    coding: resolved.coding,
    codings: resolved.coding ? [resolved.coding] : undefined,
    ...(resolved.definition?.administrationTargetCount !== undefined
      ? { administrationTargetCount: resolved.definition.administrationTargetCount } : {}),
    i18n: withMedicationSourceI18n(text, {
      en: authoredPluralSite(resolved.englishObjectText, text) ?? resolved.englishObjectText,
      ...(resolved.definition?.i18n ?? {}),
      ...(resolved.siteI18n ?? {})
    })
  };
}

function internalArgument(
  canonical: string,
  sourceText: string,
  options?: ParseOptions,
  selectedRole?: AdviceArgumentRole
): AdviceArgument | undefined {
  const definition = resolveMedicationInstructionConcept(canonical, options, selectedRole);
  // "May cause vomiting" names a finding. Only "after vomiting" makes it an event.
  if (definition?.finding && selectedRole !== AdviceArgumentRole.Activity) return undefined;
  return definition && argumentFromConceptDefinition(definition, sourceText);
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

function clockTimeArgument(
  parts: Lexeme[], start: number, end: number, input: string, normalized: string
): AdviceArgument {
  return { role: AdviceArgumentRole.Time, text: trimSemanticText(sourceFor(parts, start, end, input)), normalized };
}

function clockArgumentFromParts(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string
): AdviceArgument | undefined {
  // The same bounded clock grammar supplies HPSG schedules and a complete
  // temporal action daughter. Do not turn a clock into an opaque Object.
  const originalEnd = endExclusive;
  ({ start, endExclusive } = semanticArgumentBounds(parts, start, endExclusive));
  // Nominal trimming may already have removed the suffix's final punctuation.
  // The same registered suffix still owns that immediately adjacent token.
  const clock = parseClockAt(parts, start, Math.min(parts.length, originalEnd + 1));
  const clockEnd = clock ? start + clock.tokens.length : start;
  if (clock && (clockEnd === endExclusive ||
      clockEnd === endExclusive + 1 && /^[.;!?]$/u.test(parts[endExclusive].original)))
    return clockTimeArgument(parts, start, originalEnd, input, clock.value);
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
  if (start + first < endExclusive && distributiveEventAt(parts, start + first)) first++;
  // Exact caller nominals keep the same precedence as registered stock
  // compounds; a contained generic event cannot replace their selected role.
  const declared = options?.instructionConceptMap &&
    (resolveMedicationInstructionConcept(canonicalParts.join(" "), options) ??
      (first ? resolveMedicationInstructionConcept(canonicalParts.slice(first).join(" "), options) : undefined));
  if (declared?.role === AdviceArgumentRole.MealState) return undefined;
  const relative = !declared
    ? eventRelativeTimeAt({ tokens: parts, options, limit: endExclusive }, start) : undefined;
  if (relative && (governingRelation === undefined || governingRelation === relative.relation)) {
    const { duration } = relative, range = duration.range;
    const text = trimSemanticText(sourceFor(parts, start, endExclusive, input));
    const sourceLocale = medicationSourceLocale(text, options?.locale);
    // The complete constituent still owns Time when its endpoint units cannot
    // fit one advice quantity. Keep that wording without a partial scalar/event.
    if (range && range.low?.unit !== range.high?.unit)
      return { role: AdviceArgumentRole.Time, relation: relative.relation, text, i18n: { [sourceLocale]: text } };
    const quantity: AdviceArgument["quantity"] = range
      ? { range: { low: range.low?.value, high: range.high?.value }, unit: duration.unit }
      : { value: duration.value, unit: duration.unit,
          ...(duration.comparator ? { comparator: duration.comparator } : {}) };
    return { role: AdviceArgumentRole.Time, text, normalized: relative.timing,
      relation: relative.relation, quantity, i18n: { [sourceLocale]: text } };
  }

  const weekday = weekdayNominalAt({ tokens: parts, options, limit: endExclusive }, start + first);
  if (weekday?.end === endExclusive) return {
    role: AdviceArgumentRole.Time,
    relation: AdviceRelation.On,
    text: trimSemanticText(sourceFor(parts, start, endExclusive, input)),
    ...(weekday.dayOfWeek.length === 1 && !weekday.alternative ? { normalized: weekday.dayOfWeek[0] } : {})
  };
  let event: EventTiming | undefined;
  for (let index = first; index < canonicalParts.length; index += 1) {
    const candidate = resolveEventTimingExpression(canonicalParts, index);
    if (candidate && (!complete || index + candidate.length === canonicalParts.length)) {
      // A contained generic event cannot replace the complete declared nominal.
      if (index > first) {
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
  return {
    role: AdviceArgumentRole.Time,
    text,
    normalized: event
  };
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
): AdviceArgument | undefined {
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
      return {
        role: AdviceArgumentRole.Site,
        text,
        normalized: text,
        i18n: { [sourceLocale]: text }
      };
    }

    const i18n: Record<string, string> = {};
    const sourceLocale = baseLanguageTag(inferMedicationLocale(base.text, "en")) ?? "en";
    for (const adapter of registeredInstructionActionLocaleAdapters()) {
      const locale = adapter.locale;
      const relative = realizeBodySiteRestriction(restriction, locale);
      const baseText = localizedValue(base.i18n, locale) ?? (locale === sourceLocale ? base.text : undefined);
      if (relative && baseText) i18n[locale] = joinLocalizedTokens(locale, [baseText, relative]);
    }
    return {
      role: AdviceArgumentRole.Site,
      text,
      normalized: i18n.en ?? text,
      i18n
    };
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
  const sourceWording = resolution.wording;
  return {
    role: AdviceArgumentRole.Result, text, normalized: text,
    components: [
      { role: "head", text: resolution.subject, coding: subject.coding ? { ...subject.coding } : undefined },
      { role: "qualifier", text: "resolved" }
    ],
    i18n: composeLocalizedRecords([labels], ([head], target) => {
      const adapter = getInstructionActionLocaleAdapter(target);
      return target === sourceProvider.locale && sourceWording !== undefined
        ? adapter.renderConditionResolution?.(head, sourceWording)
        : adapter.renderConditionResolution?.(head);
    })
  };
}

function argumentFromParts(
  parts: Lexeme[],
  start: number,
  endExclusive: number,
  input: string,
  preferredRole: AdviceArgumentRole | undefined,
  options?: ParseOptions,
  selectedRole?: AdviceArgumentRole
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
  if (qualifiedSite) return qualifiedSite;
  const direct = text === canonical
    ? internalArgument(canonical, text, options, selectedRole)
    : internalArgument(text, text, options, selectedRole) ?? internalArgument(canonical, text, options, selectedRole);
  if (direct) {
    // A terminology entry's typed role is stronger evidence than a
    // constructional fallback. The fallback is only for opaque/free text.
    return direct;
  }
  // "after each bowel movement": the determiner counts a registered event.
  if (/^(?:each|every)$/u.test(key(parts[nominalStart])) && nominalStart + 1 < endExclusive) {
    const event = argumentFromParts(parts, nominalStart + 1, endExclusive, input, undefined, options, AdviceArgumentRole.Activity);
    if (event?.role === AdviceArgumentRole.Activity && event.coding?.code)
      return { ...event, text, i18n: { en: text, ...composeLocalizedRecords([event.i18n],
        ([name], locale) => locale === "th" ? `${name}ทุกครั้ง` : undefined) } };
  }
  if (parts[endExclusive - 1].original === "ทุกครั้ง" && start + 1 < endExclusive) {
    const event = argumentFromParts(parts, start, endExclusive - 1, input, undefined, options, AdviceArgumentRole.Activity);
    if (event?.role === AdviceArgumentRole.Activity && event.coding?.code)
      return { ...event, text, i18n: { ...composeLocalizedRecords([event.i18n ?? event.coding.i18n],
        ([name], locale) => locale === "th" ? undefined : `each ${name}`), th: text } };
  }
  let resolvedSite = codingFromSite(text, options);
  if (!resolvedSite && isBodySiteNominalModifier(key(parts[start]))) {
    const nominal = bodySiteModifierNominalAt(parts, start, options?.siteCodeMap, {
      bodySiteContext: options?.context?.bodySiteContext, allowTerminalModifierInheritance: true
    }, endExclusive);
    if (nominal?.start === start && nominal.end === endExclusive)
      resolvedSite = argumentFromResolvedSite(nominal.site, text);
  }
  if (resolvedSite) {
    if (preferredRole === AdviceArgumentRole.Destination) resolvedSite.role = AdviceArgumentRole.Destination;
    return resolvedSite;
  }
  const coordinated = coordinatedTypedArgumentFromParts(parts, start, endExclusive, input, options);
  if (coordinated) return coordinated;
  const adviceNominal = resolveAdviceNominalArgument(canonical, text);
  if (adviceNominal) return adviceNominal;
  if (preferredRole === AdviceArgumentRole.Result) {
    const result = knownResolutionResult(text, options);
    if (result) return result;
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
  // A coordinator can join activity daughters, but is not an unresolved
  // activity itself. Complete configured/typed nominals above retain priority.
  if ((preferredRole === AdviceArgumentRole.Activity || preferredRole === AdviceArgumentRole.Result) &&
      canonicalParts.length > 0 && canonicalParts.every(part => ACTION_COORDINATION_CONNECTORS.has(part)))
    return undefined;
  const allPartsCanonical = parts
    .slice(start, endExclusive)
    .every((part) => Boolean(part.canonical));
  return {
    role: preferredRole ?? AdviceArgumentRole.Object,
    text,
    // The canonical token sequence was a lookup candidate, not a selected
    // translation of this unresolved nominal. Keep its source noun complete;
    // registered articles may still be omitted from the display form.
    normalized: allPartsCanonical && canonical
      ? trimSemanticText(sourceFor(parts, nominalStart, endExclusive, input)).toLowerCase()
      : text.toLowerCase()
  };
}

function argumentCoordinationMembers(parts: Lexeme[], start: number, endExclusive: number):
  Array<{ start: number; end: number; connector: string }> {
  const members: Array<{ start: number; end: number; connector: string }> = [];
  let memberStart = start, connector = "";
  for (let index = start; index < endExclusive; index++) {
    const token = key(parts[index]);
    if (token !== "," && !ACTION_COORDINATION_CONNECTORS.has(token)) continue;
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

/** An article with a bare dose noun: "a dose", "the dose". A count stays an amount. */
function givenDoseEnd(parts: Lexeme[], start: number, options?: ParseOptions): number | undefined {
  let head = start;
  while (parts[head] && (EVENT_ARTICLE_TOKENS.has(key(parts[head])) || INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[head])))) head++;
  return head > start && parts[head] &&
    resolveMedicationInstructionConcept(key(parts[head]), options)?.code === "medication-dose" ? head + 1 : undefined;
}

/** "After a dose" names when the medicine was given, never an amount to take. */
function givenDoseArgument(
  parts: Lexeme[], start: number, endExclusive: number, input: string, offset: number,
  relation: AdviceRelation | undefined, options?: ParseOptions
): AdviceArgument | undefined {
  if (relation !== AdviceRelation.After && relation !== AdviceRelation.Before) return undefined;
  const bounds = semanticArgumentBounds(parts, start, endExclusive);
  if (bounds.start >= bounds.endExclusive || givenDoseEnd(parts, bounds.start, options) !== bounds.endExclusive) return undefined;
  const given = internalArgument("administration of the dose",
    trimSemanticText(sourceFor(parts, bounds.start, bounds.endExclusive, input)), options);
  return given && { ...given, relation, span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) };
}

function timeArgumentsFromParts(
  parts: Lexeme[], start: number, endExclusive: number, input: string,
  offset: number, relation: AdviceRelation | undefined, singleEnd = endExclusive, options?: ParseOptions,
  nominalComplement = false, complete = false
): AdviceArgument[] | undefined {
  const given = givenDoseArgument(parts, start, endExclusive, input, offset, relation, options);
  if (given) return [given];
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
  // Adjacent Thai event nominals share the same selected schedule list.
  // Require complete registered daughters and contiguous source characters;
  // an unknown tail or a complete configured nominal keeps its own meaning.
  if (members.length === 1 && start + 1 < endExclusive &&
      parts[start].sourceEnd === parts[start + 1].sourceStart &&
      parts[start].compactEventCoordination && parts[start + 1].compactEventCoordination) {
    const source = sourceFor(parts, start, endExclusive, input);
    const completeNominal = options?.instructionConceptMap &&
      (internalArgument(source, source, options) ??
        internalArgument(canonicalTokenRange(parts, start, endExclusive), source, options));
    if (completeNominal) return completeNominal.role === AdviceArgumentRole.Time ||
        completeNominal.role === AdviceArgumentRole.MealState
      ? [{ ...completeNominal, relation, span: rangeFor(parts, start, endExclusive, offset) }] : undefined;
    const adjacent: typeof members = [];
    for (let index = start; index < endExclusive;) {
      const event = eventTimingExpressionAt(parts, index);
      const next = event && index + event.length;
      if (!next || next > endExclusive || !parts[index].compactEventCoordination || index > start &&
          parts[index - 1].sourceEnd !== parts[index].sourceStart) {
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
  // A licensed choice remains one complete temporal complement.
  if (alternative) {
    const bounds = semanticArgumentBounds(parts, start, coordinatedEnd);
    const complete = argumentFromParts(parts, bounds.start, bounds.endExclusive,
      input, AdviceArgumentRole.Time, options);
    return complete ? [{ ...complete, role: AdviceArgumentRole.Time, relation,
      span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) }] : undefined;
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
  const daughters = members.map((member) => {
    const text = trimSemanticText(sourceFor(parts, member.start, member.end, input));
    const canonical = parts.slice(member.start, member.end).map(key).join(" ");
    return internalArgument(canonical, text, options) ?? codingFromSite(text, options) ??
      resolveAdviceNominalArgument(canonical, text);
  });
  const first = daughters[0];
  if (!first?.role || [
    AdviceArgumentRole.Activity, AdviceArgumentRole.Substance, AdviceArgumentRole.Object,
    AdviceArgumentRole.Material, AdviceArgumentRole.Site
  ].indexOf(first.role) < 0) return undefined;
  if (!daughters.every((daughter) =>
    daughter?.role === first.role && Boolean(daughter.conceptId || daughter.coding?.code)
  )) return undefined;
  const i18n = composeLocalizedRecords(
    daughters.map(daughter => {
      if (daughter?.role !== AdviceArgumentRole.Site || daughter.i18n?.th) return daughter?.i18n;
      // A list is translated whole. One member without its own label uses the body-site wording.
      const label = getInstructionActionLocaleAdapter("th").bodySiteTranslation?.(daughter.text,
        codingSystemWithSnomedDefault(daughter.coding) === SNOMED_SYSTEM ? daughter.coding?.code : undefined);
      return label && /[\u0E00-\u0E7F]/u.test(label) ? { ...daughter.i18n, th: label } : daughter.i18n;
    }),
    (values, locale) => {
      let result = values[0];
      for (let index = 1; index < values.length; index += 1) {
        const joining = members[index].connector;
        if (joining === ",") {
          result += `, ${values[index]}`;
        } else {
          const translated = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N[joining], locale) ?? joining;
          result = joinLocalizedTokens(locale, [result, translated, values[index]]);
        }
      }
      return result;
    }
  );
  const text = trimSemanticText(sourceFor(parts, start, endExclusive, input));
  // Each member resolved, so an English list reads best exactly as it was written.
  if (first.role === AdviceArgumentRole.Site && i18n?.en && /^[a-z ,]+$/iu.test(text)) i18n.en = text.toLowerCase();
  const codedNominals = first.role === AdviceArgumentRole.Object &&
    daughters.every(daughter => daughter?.coding?.code && daughter.conceptId === daughter.coding.code) ||
    first.role === AdviceArgumentRole.Substance &&
    daughters.every(daughter => daughter?.coding?.code);
  const components: AdviceArgument["components"] = codedNominals ? [] : undefined;
  if (components) for (let index = 0; index < daughters.length; index++) {
    if (index) components.push({ role: "qualifier", text: members[index].connector });
    const daughter = daughters[index]!;
    components.push({ role: "head", text: daughter.normalized ?? daughter.text, coding: daughter.coding });
  }
  return {
    role: first.role,
    text,
    normalized: i18n?.en ?? text.toLowerCase(),
    i18n,
    ...(components ? { components } : {})
  };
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

/** The relation introduced at this token, with "only" belonging to the condition after it. */
function actionRelationAt(
  parts: Lexeme[], index: number, preferredSemanticClasses?: readonly string[]
): AdviceRelation | undefined {
  return actionArgumentRelation(key(parts[index]), preferredSemanticClasses) ??
    restrictedConditionRelation(key(parts[index]), key(parts[index + 1]));
}

/** A participle introducing a tool immediately after a measured amount
 * fills the same material slot as With. Other uses stay activities. */
function measuredInstrumentAt(
  parts: Lexeme[], index: number, definition: ActionDefinition | undefined, options?: ParseOptions,
  argumentStart?: number
): AdviceRelation | undefined {
  if (definition?.argumentParser !== "object-amount-material" ||
      !MEASUREMENT_INSTRUMENT_LEADS.has(key(parts[index]))) return undefined;
  // A partitive can intervene between the measured head and the tool.
  if (argumentStart !== undefined && definition.semanticClass === "measure") {
    const head = medicationAmountAt({ tokens: parts, options, limit: index }, argumentStart);
    if (head?.unit && head.end < index && instructionQuantityNominalStart(parts, head.end, index) > head.end)
      return AdviceRelation.With;
  }
  const unit = dottedDoseUnitAt(parts, index - 2) ? index - 2 : index - 1;
  if (unit < 1 || index + 1 >= parts.length) return undefined;
  const amount = medicationAmountAt({ tokens: parts, options, limit: index }, unit - 1);
  return amount?.unit && (amount.end === unit + 1 || amount.end === index) ? AdviceRelation.With : undefined;
}

interface DoseSlotTimeCandidate { governorIndex: number; end: number; relation: AdviceRelation }

function relationIndex(parts: Lexeme[], start: number, endExclusive: number, options?: ParseOptions,
  anatomicalAnchors = false, definition?: ActionDefinition, selectedDoseSlot?: { time?: DoseSlotTimeCandidate }): number {
  const quantityContext = { tokens: parts, options, limit: endExclusive };
  let doseSlotEnd: number | undefined;
  for (let index = start; index < endExclusive; index += 1) {
    const amount = medicationAmountAt(quantityContext, index);
    if (amount) {
      // A selected destination valence owns a relation between two complete
      // amounts. A relation inside one number/unit daughter remains a range.
      const boundary = amount.rangeConnectorIndex;
      if (definition?.argumentParser === "amount-material-destination" && boundary !== undefined &&
          relationHasSemanticClass(actionArgumentRelation(key(parts[boundary])), "locative")) return boundary;
      index = amount.end - 1;
      continue;
    }
    const calendar = weekdayNominalAt(quantityContext, index);
    if (calendar) { index = calendar.end - 1; continue; }
    const lower = key(parts[index]);
    // AT in "at most 2 tablets" belongs to the amount, not the location.
    // Reuse the bounded quantity lexeme inside this existing relation walk.
    const quantity = DOSE_COMPARATOR_PREFIXES.has(lower)
      ? doseComparatorNumberAt(parts, index, endExclusive, lower) : undefined;
    if (quantity) { index = quantity.numericIndex; continue; }
    const relation = actionRelationAt(parts, index) ?? (definition && index + 1 < endExclusive
      ? measuredInstrumentAt(parts, index, definition, options, start) : undefined);
    // A bounded temporal relation requires its selected duration. Its
    // unquantified spatial homograph remains with the anatomical nominal.
    if (relationHasGrammarFeature(relation, "includeDuration") &&
        !relationHasGrammarFeature(relation, "durationLead") &&
        !clinicalDurationAt(quantityContext, index + 1)) continue;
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
      DOSE_UNIT_CONNECTORS.has(key(parts[start + 1])) && CONNECTORS.has(key(parts[start + 1]))) start++;
  while (start < end) {
    const current = key(parts[start]);
    if (!DOSE_UNIT_CONNECTORS.has(current) || !CONNECTORS.has(current)) break;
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
    const resolvedContext = resolveBodySitePhrase(contextualSite, options?.siteCodeMap, {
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
      const resolved = resolveBodySitePhrase(siteText, options?.siteCodeMap, {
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
  options?: ParseOptions
): InstructionQuantityUnitMatch | undefined {
  const compound = compoundDoseUnitAt({ tokens: parts, options, limit: endExclusive }, start);
  if (compound) return { unit: compound.unit, endExclusive: compound.end };
  const maxSpan = Math.min(3, endExclusive - start);
  const attachedHyphen = parts[start - 1]?.kind === "NUMBER" &&
    parts[start - 1].sourceEnd === parts[start]?.sourceStart && key(parts[start]).startsWith("-");
  for (let span = maxSpan; span >= 1; span -= 1) {
    const surface = parts.slice(start, start + span).map((part) => key(part)).join(" ");
    const unit = normalizeUnit(attachedHyphen ? surface.slice(1) : surface, options);
    if (unit) return { unit, endExclusive: start + span };
  }
  const head = key(parts[start]);
  for (const compound of COMPOUND_DOSE_UNITS) {
    if (compound.head !== head || !compound.requiresProductContext || compound.tails.length) continue;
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
    // A count with an attributive strength still has a measured
    // presentation. Its complete Amount prevents a trailing cadence from
    // being swallowed by an otherwise untyped procedural Object.
    let unitStart = POST_QUANTITY_MODIFIERS.has(modifier) ? afterNumber + 1 : afterNumber;
    if (DOSE_UNIT_CONNECTORS.has(unitStart === afterNumber ? modifier : key(parts[unitStart])))
      unitStart = doseUnitIndexAfter(quantityContext, unitStart) ?? unitStart;
    if (!qualified?.rawUnit && parts[unitStart]?.productStrength === "attributive")
      unitStart = doseUnitIndexAfter(quantityContext, unitStart + 1) ?? unitStart + 1;
    const compactUnit = qualified?.rawUnit ? normalizeUnit(qualified.rawUnit, options) : undefined;
    const unitMatch = qualified?.rawUnit
      ? compactUnit ? { unit: compactUnit, endExclusive: numberIndex + 1 } : undefined
      : instructionQuantityUnitAt(parts, unitStart, endExclusive, options);
    if (!unitMatch || unitMatch.endExclusive > numberEndExclusive) continue;
    const unitToken = parts[unitMatch.endExclusive - 1];
    if (!unitToken) continue;
    const unit = unitMatch.unit;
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

function durationArgumentAt(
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
  // "A second dose" numbers the dose; it does not last one second.
  if (measured && impliedSingleDoseAt(parts, cursor, undefined, parts.length)) return undefined;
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
  for (let index = start; index < parts.length; index += 1) {
    if (parts[index].sourceEnd === relative) return index + 1;
  }
  return undefined;
}

function partIndexForAbsoluteSourceStart(
  parts: Lexeme[],
  sourceStart: number,
  offset: number
): number | undefined {
  const relative = sourceStart - offset;
  for (let index = 0; index < parts.length; index += 1) {
    if (parts[index].sourceStart === relative) return index;
  }
  return undefined;
}

function preferredRinseRole(relation: AdviceRelation | undefined): AdviceArgumentRole | undefined {
  if (relation === undefined) return undefined;
  return relationHasGrammarFeature(relation, "rinseTimeComplement")
    ? AdviceArgumentRole.Time
    : relationHasSemanticClass(relation, "temporal")
      ? AdviceArgumentRole.Result : AdviceArgumentRole.Substance;
}

interface ActionArgumentParseContext {
  definition: ActionDefinition;
  parts: Lexeme[];
  actionIndex: number;
  argumentStart: number;
  segmentEnd: number;
  input: string;
  offset: number;
  options?: ParseOptions;
  polarity?: AdvicePolarity;
  relation?: AdviceRelation;
  relIndex: number;
  relationTargetEnd: number;
  conditionalTail: boolean;
  relationTimes?: AdviceArgument[];
  accompaniment?: AdviceArgument;
  amount?: AdviceArgument;
  duration?: AdviceArgument;
  interleavedCadence?: TextRange;
  firstAdministrationTime?: AdviceArgument;
  separableParticleIndex?: number;
}
interface ParsedActionArguments {
  args: AdviceArgument[];
  semanticEnd?: number;
  tailRelationIndex?: number;
  ownsFrameRelation?: true;
  ownsAmount?: true;
}
type ActionArgumentParser = (context: ActionArgumentParseContext) => ParsedActionArguments;
function unresolvedObjectArgument(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Object && !argument.conceptId &&
    !argument.coding?.code && !argument.codings?.length && !argument.i18n && !argument.quantity;
}
/** The selected nominal owns its one registered restrictor; realization
 * composes that fact without assigning a code to the authored whole object. */
function selectedDoseSlotObjectLabels(
  selected: MedicationDoseSlotEventSelection, source: string, preserveSource = true
): Readonly<Record<string, string>> | undefined {
  if (!selected.timing) return undefined;
  // A directional target keeps its governor. HS already denotes Before Sleep;
  // other temporal relations are separate daughters, not bare slot labels.
  if (selected.relation && !relationHasGrammarFeature(selected.relation, "directTimeRealization") &&
      !(selected.relation === AdviceRelation.Before && selected.timing === EventTiming["Before Sleep"])) return undefined;
  const labels = medicationDoseSlotNominalLabels(selected.timing);
  if (!labels || !selected.restrictive) return labels;
  const composed = composeLocalizedRecords([labels], ([head], locale) =>
    getInstructionActionLocaleAdapter(locale).realizeObjectDeterminer?.(head, "restrictive"));
  if (composed && preserveSource) composed[inferMedicationLocale(source)] = source;
  return composed;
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


function doseHeadCoversPrefix(
  c: Pick<ActionArgumentParseContext, "parts" | "argumentStart" | "offset" | "amount">,
  endExclusive: number
): boolean {
  const span = c.amount?.span;
  const { parts, argumentStart, offset } = c;
  if (!span || endExclusive <= argumentStart || span.end !== offset + parts[endExclusive - 1].sourceEnd)
    return false;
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
    "offset" | "options" | "duration" | "amount">
): AdviceArgument | undefined {
  const { parts, argumentStart, segmentEnd, input, offset, options, duration } = c;
  if (!duration?.span || !duration.quantity || duration.relation || !c.amount?.span) return undefined;
  const durationStart = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
  if (durationStart === undefined || durationStart <= argumentStart ||
      relationHasGrammarFeature(actionArgumentRelation(key(parts[durationStart])), "includeDuration") ||
      relationHasGrammarFeature(actionArgumentRelation(key(parts[durationStart])), "durationComplement")) return undefined;
  const endsBeforeAnchor = doseHeadCoversPrefix(c, durationStart);
  const anchorStart = endsBeforeAnchor
    ? partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset)
    : partIndexAfterAbsoluteSourceEnd(parts, c.amount.span.end, offset);
  if (anchorStart === undefined || anchorStart >= segmentEnd ||
      !endsBeforeAnchor && (anchorStart >= durationStart || !doseHeadCoversPrefix(c, anchorStart))) return undefined;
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

function measuredFirstDoseTime(c: ActionArgumentParseContext): ParsedActionArguments | undefined {
  const { parts, segmentEnd, input, offset, options } = c;
  const time = c.firstAdministrationTime ?? measuredFirstDoseArgument(c);
  if (!time?.span) return undefined;
  const end = partIndexAfterAbsoluteSourceEnd(parts, time.span.end, offset);
  if (end === undefined) return undefined;
  const tail = semanticArgumentBounds(parts, end, segmentEnd);
  const tailRelation = tail.start < tail.endExclusive ? actionArgumentRelation(key(parts[tail.start])) : undefined;
  const args = [time];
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
    if (qualifier) purposeBoundarySelected = true;
    if (qualifier === "attributed") pushArgument(args, { role: AdviceArgumentRole.Manner, text, span });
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

/** The bounded object valence owns the selected referent and its determiner
 * before the graph or a target language realizes the action. */
function selectDeterminedAdviceObject(c: ActionArgumentParseContext, object: AdviceArgument, start: number, end: number): AdviceArgument {
  const { parts, input, offset, options, actionIndex, argumentStart } = c;
  const actionHead = sourceFor(parts, actionIndex, argumentStart, input);
  let language = getInstructionActionLocaleAdapter(inferMedicationLocale(object.text));
  let qualifier: ReturnType<NonNullable<typeof language.qualifiedObjectNominal>> =
    language.countedObjectNominal?.(object.text) ?? language.qualifiedObjectNominal?.(object.text, actionHead);
  if (!qualifier && options?.locale) {
    const configured = getInstructionActionLocaleAdapter(options.locale);
    if (configured !== language) {
      language = configured;
      qualifier = language.qualifiedObjectNominal?.(object.text, actionHead);
    }
  }
  if (!qualifier) return object;
  const definition = resolveMedicationInstructionConcept(qualifier.head, options);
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
  if (!suppliedNominal) {
    const localized = composeLocalizedRecords([selected.i18n], ([head], target) =>
      getInstructionActionLocaleAdapter(target).realizeObjectDeterminer?.(head, qualifier.determiner));
    selected.i18n = localized ?? {};
    selected.i18n[language.locale] = text;
  }
  selected.span = { start: offset + from, end: offset + to };
  return selected;
}

function terminalMannerArgument(
  parts: Lexeme[], start: number, endExclusive: number, input: string,
  offset: number, options?: ParseOptions
): { start: number; argument: AdviceArgument } | undefined {
  // A language may tokenize one clinical manner as several words. Reuse the
  // same bounded lexical daughter before an object or after a selected site.
  for (let index = Math.max(start, endExclusive - 3); index < endExclusive; index += 1) {
    const surface = trimSemanticText(sourceFor(parts, index, endExclusive, input));
    const canonical = parts.slice(index, endExclusive).map(key).join(" ");
    const declared = resolveMedicationInstructionConcept(surface, options) ??
      resolveMedicationInstructionConcept(canonical, options);
    if (declared?.role === AdviceArgumentRole.Manner)
      return { start: index, argument: { ...argumentFromConceptDefinition(declared, surface),
        span: rangeFor(parts, index, endExclusive, offset) } };
    const modifier = resolveAdviceMannerModifier(canonical) ?? resolveAdviceMannerModifier(surface);
    if (modifier) return { start: index, argument: {
      role: AdviceArgumentRole.Manner, text: surface, normalized: modifier.lemma,
      conceptId: modifier.lemma, i18n: { en: modifier.lemma, ...(modifier.i18n ?? {}) },
      span: rangeFor(parts, index, endExclusive, offset)
    } };
  }
  return undefined;
}

function siteWithTerminalAdjuncts(
  parts: Lexeme[], start: number, endExclusive: number, input: string,
  offset: number, options?: ParseOptions
): AdviceArgument[] | undefined {
  ({ start, endExclusive } = semanticArgumentBounds(parts, start, endExclusive));
  const siteEndingAt = (end: number): AdviceArgument | undefined => {
    const site = argumentFromParts(parts, start, end, input, undefined, options);
    return site?.role === AdviceArgumentRole.Site
      ? { ...site, span: rangeFor(parts, start, end, offset) } : undefined;
  };
  const manner = terminalMannerArgument(parts, start, endExclusive, input, offset, options);
  if (manner && manner.start > start) {
    const site = siteEndingAt(manner.start);
    if (site) return [site, manner.argument];
  }
  for (let index = start + 1; index < endExclusive; index += 1) {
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

/** In a purpose complement an event or product qualifier modifies the Activity nominal.
 * Keep an independent action with its own dose available to the caller. */
export function timedMedicationActivityAt(context: QuantityLexicalContext, start: number) {
  const { tokens, state } = context;
  const limit = context.limit ?? tokens.length;
  const clock = parseClockAt(tokens, start, limit, state?.consumed);
  const temporal = clock?.tokens.length ?? eventTimingExpressionAt(tokens, start, state?.consumed)?.length;
  const length = temporal ?? (quantityTokenAvailable(context, start) && quantityTokenAvailable(context, start + 1) &&
    PRODUCT_PURPOSE_MODIFIERS.get(normalizeTokenLower(tokens[start + 1]))?.has(normalizeTokenLower(tokens[start])) ? 1 : 0);
  if (!length || start + length >= limit) return;
  const noun = activityEventNominalAt(context, start + length);
  if (!noun?.activity || noun.hasEventPhase ||
      !isMedicationAdministrationMethod(normalizeTokenLower(tokens[noun.start]), context.options)) return;
  const next = quantityTokenAvailable(context, noun.end) ? normalizeTokenLower(tokens[noun.end]) : undefined;
  const modifier = next && DOSE_TARGET_NOMINAL_MODIFIERS.has(next) && !INSTRUCTION_NOMINAL_ARTICLES.has(next) &&
    (noun.end + 1 === limit || isPunctuation(normalizeTokenLower(tokens[noun.end + 1])) ||
      !temporal && cadenceNominalEnd(context, noun.end + 1) !== undefined);
  return { start: noun.start, headEnd: noun.end, end: modifier ? noun.end + 1 : noun.end, product: !temporal };
}

const DEFAULT_ACTION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, offset, options, relation, relIndex,
    relationTargetEnd, conditionalTail, duration, separableParticleIndex } = c;
  const qualifiedSite = qualifiedSiteArgumentFromParts(
    parts, argumentStart, segmentEnd, input, options, relIndex
  );
  if (qualifiedSite) return { args: [qualifiedSite] };
  const measuredTime = measuredFirstDoseTime(c);
  if (measuredTime) return measuredTime;
  // The time qualifies the purpose of the measured Object. It cannot
  // supply a distinct Time for the prohibition or an affirmative Action.
  if (relation === AdviceRelation.For && c.amount?.quantity?.unit && c.amount.span && !duration &&
      isMedicationWithholdingHeadCandidate(c.definition, c.polarity === AdvicePolarity.Negate) &&
      c.amount.span.start === offset + parts[argumentStart].sourceStart && relIndex > argumentStart &&
      c.amount.span.end <= offset + parts[relIndex - 1].sourceEnd) {
    const context = { tokens: parts, options, limit: segmentEnd };
    const purpose = timedMedicationActivityAt(context, relIndex + 1);
    // A following material belongs to the same warning and keeps its
    // own governor. A meal or other temporal landmark is not a material.
    const following = purpose && purpose.end === relationTargetEnd && purpose.end < segmentEnd
      ? actionArgumentRelation(key(parts[purpose.end])) : undefined;
    const companion = purpose && relationHasSemanticClass(following, "accompaniment") &&
        relationIndex(parts, purpose.end + 1, segmentEnd, options) < 0 &&
        !timeArgumentFromParts(parts, purpose.end + 1, segmentEnd, input, false, options)
      ? nominalAccompanimentArgument(parts, purpose.end + 1, segmentEnd, input, offset, following, options)
      : undefined;
    const from = purpose && (purpose.end === segmentEnd || companion ||
        cadenceNominalEnd(context, purpose.end) === segmentEnd)
      ? partIndexAfterAbsoluteSourceEnd(parts, c.amount.span.end, offset) : undefined;
    const object = purpose && from !== undefined && from <= relIndex
      ? argumentFromParts(parts, from, purpose.end, input, undefined, options) : undefined;
    if (purpose && object && from !== undefined && object.role === AdviceArgumentRole.Object) {
      const args: AdviceArgument[] = [c.amount, { ...object, span: rangeFor(parts, from, purpose.end, offset) }];
      if (companion) args.push(companion);
      else if (purpose.end < segmentEnd) args.push({ role: AdviceArgumentRole.Time,
        text: sourceFor(parts, purpose.end, segmentEnd, input), span: rangeFor(parts, purpose.end, segmentEnd, offset) });
      return { args, ownsFrameRelation: true, tailRelationIndex: -1 };
    }
  }
  // This valence owns one nominal complement. An unparsed negative tail must
  // remain source-backed rather than inherit the recognized action's coverage.
  const semanticEnd = relationTargetEnd < segmentEnd &&
    actionArgumentRelation(key(parts[relationTargetEnd])) === AdviceRelation.Without
      ? relationTargetEnd : undefined;
  let objectEnd = separableParticleIndex !== undefined
    ? separableParticleIndex
    : relIndex >= 0 ? relIndex : segmentEnd;
  const cadenceStart = c.interleavedCadence
    ? partIndexForAbsoluteSourceStart(parts, c.interleavedCadence.start, offset) : undefined;
  if (cadenceStart !== undefined) objectEnd = Math.min(objectEnd, cadenceStart);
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
  let finalManner = selectedManner?.argument;
  if (selectedManner) objectEnd = selectedManner.start;
  let typedLocalTimes: AdviceArgument[] | undefined;
  let selectedDoseSlot: MedicationDoseSlotEventSelection | undefined;
  let selectedMeasuredDoseSlot = false;
  for (let index = argumentStart; index < objectEnd; index += 1) {
    const candidate = resolveMedicationInstructionConcept(key(parts[index]), options) ??
      timeArgumentFromParts(parts, index, index + 1, input, true, options, true) ??
      resolveCompoundAdviceNominalAt(parts, index)?.argument;
    if (candidate?.role === AdviceArgumentRole.Time || candidate?.role === AdviceArgumentRole.MealState) {
      // Complete registered nominals keep precedence over contained adjuncts.
      const nominalParts = parts.slice(argumentStart, objectEnd);
      const nominalWords = nominalParts.map(key);
      const slot: MedicationDoseSlotEventSelection = {};
      let completeDoseSlot = medicationDoseSlotNominalEnd(nominalWords, options, true, slot) === nominalWords.length;
      const amountSpan = !completeDoseSlot && c.amount?.quantity ? c.amount.span : undefined;
      if (amountSpan) {
        // Reuse the selected measurement daughter; the remaining whole nominal
        // must independently name one complete registered medication dose slot.
        const amountStart = nominalParts.findIndex(part => offset + part.sourceStart === amountSpan.start);
        const amountEnd = amountStart < 0 ? 0 : nominalParts.findIndex((part, index) =>
          index >= amountStart && offset + part.sourceEnd === amountSpan.end) + 1;
        if (amountEnd > amountStart && amountStart >= 0) {
          const words = nominalWords.slice(0, amountStart).concat(nominalWords.slice(amountEnd));
          completeDoseSlot = medicationDoseSlotNominalEnd(words, options, true, slot) === words.length &&
            slot.timing !== undefined;
          selectedMeasuredDoseSlot = completeDoseSlot;
        }
      }
      if (completeDoseSlot) {
        selectedDoseSlot = slot;
        break;
      }
      const nominalSource = sourceFor(parts, argumentStart, objectEnd, input);
      const complete = internalArgument(nominalSource, nominalSource, options) ??
        internalArgument(nominalWords.join(" "), nominalSource, options);
      if (complete) {
        if (complete.role === AdviceArgumentRole.Time || complete.role === AdviceArgumentRole.MealState) {
          typedLocalTimes = [{ ...complete, span: rangeFor(parts, argumentStart, objectEnd, offset) }];
          objectEnd = argumentStart;
        }
        break;
      }
      // A registered administration reference can select a complete registered
      // Time nominal without promoting that local time into the regimen.
      const reference = index > argumentStart
        ? resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, index), options)
        : undefined;
      const referenceTime = reference?.role === AdviceArgumentRole.Object && reference.localInstructionObject === true
        ? internalArgument(canonicalTokenRange(parts, index, objectEnd),
            trimSemanticText(sourceFor(parts, index, objectEnd, input)), options)
        : undefined;
      const times = referenceTime?.role === AdviceArgumentRole.Time
        ? [{ ...referenceTime, span: rangeFor(parts, index, objectEnd, offset) }]
        : timeArgumentsFromParts(parts, index, objectEnd, input, offset,
            undefined, objectEnd, options, true, true);
      if (!times) continue;
      typedLocalTimes = times;
      objectEnd = index;
      break;
    }
  }
  let object = argumentFromParts(parts, argumentStart, objectEnd, input, undefined, options,
    definitionCanRepresentPrimaryAdministration(c.definition) ? AdviceArgumentRole.Object : undefined);
  if (object && unresolvedObjectArgument(object) && selectedDoseSlot?.timing) {
    // The complete selected nominal owns its labels, not its contained Time.
    const labels = selectedDoseSlotObjectLabels(selectedDoseSlot, object.text, !selectedMeasuredDoseSlot);
    const dose = labels && !selectedDoseSlot.restrictive && !selectedMeasuredDoseSlot &&
      getMedicationInstructionConcept("medication-dose");
    if (labels && (dose || selectedDoseSlot.restrictive || selectedMeasuredDoseSlot)) object = {
      ...(dose ? argumentFromConceptDefinition(dose, object.text) : object),
      normalized: object.normalized, i18n: { ...labels },
      span: rangeFor(parts, argumentStart, objectEnd, offset)
    };
  }
  // "The second tablet" and "another dose" keep which one is meant in every locale.
  const numbered = object && !object.conceptId &&
    getInstructionActionLocaleAdapter(inferMedicationLocale(object.text)).countedObjectNominal?.(object.text);
  if (object?.role === AdviceArgumentRole.Object && c.definition.semanticClass === "medical_advice")
    object = selectDeterminedAdviceObject(c, object, argumentStart, objectEnd);
  else if (object && numbered) {
    // The noun stays this action's own words; only its label is localized.
    const labels = selectDeterminedAdviceObject(c, { ...object }, argumentStart, objectEnd).i18n;
    if (labels) object = { ...object, i18n: labels };
  }
  if (!finalManner && object?.role === AdviceArgumentRole.Object && !object.conceptId &&
      c.definition.methodBoundMannerConcepts?.length) {
    const bounds = semanticArgumentBounds(parts, argumentStart, objectEnd);
    const qualified = qualifiedInstructionObject(c, bounds.start, bounds.endExclusive);
    if (qualified) {
      object = qualified.object;
      finalManner = qualified.manner;
    }
  }
  if (!finalManner && object?.role === AdviceArgumentRole.Object && !object.conceptId &&
      !object.coding?.code && c.definition.applicationVerb) {
    // An unmeasured registered presentation can qualify a complete material
    // nominal. Keep both typed daughters; do not infer a length or reuse another
    // manner's clinical code. Exact whole provider nominals were selected above.
    for (let index = argumentStart + 1; index < objectEnd - 1; index += 1) {
      if (!DOSE_UNIT_CONNECTORS.has(key(parts[index]))) continue;
      const manner = terminalMannerArgument(parts, argumentStart, index, input, offset, options);
      if (manner?.start !== argumentStart || !manner.argument.conceptId) continue;
      const material = argumentFromParts(parts, index + 1, objectEnd, input, undefined, options);
      if (material?.role !== AdviceArgumentRole.Material || !material.conceptId) continue;
      object = { ...material, span: rangeFor(parts, index + 1, objectEnd, offset) };
      finalManner = manner.argument;
      break;
    }
  }
  // Exact provider and typed nominals stay authoritative. The shared quantity
  // owner separates an otherwise opaque measured noun from its Amount once.
  if (c.definition.semanticClass === "ingest" && object?.role === AdviceArgumentRole.Object &&
      !object.conceptId && !object.coding?.code) {
    if (c.amount?.quantity) object = quantifiedEntityArgument(
      parts, argumentStart, objectEnd, input, offset, object.role, options, object) ?? object;
    // Ingest advice already admits qualified fluid nominals. Reuse that
    // lexical owner without inventing a dose unit for an authored container.
    if (!object.conceptId) {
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
  // The typed Amount already owns its exact source phrase and span. A second
  // untyped copy must not turn a recognized qualified quantity into opaque text.
  const amountOnly = object?.role === AdviceArgumentRole.Object && c.amount?.quantity &&
    (object.text === c.amount.text || c.amount.span &&
      c.amount.span.start === offset + parts[argumentStart]?.sourceStart &&
      c.amount.span.end === offset + parts[objectEnd - 1]?.sourceEnd);
  // A measured repeat can name its target before its dose. Only a terminal
  // selected Amount can leave a separate Object. Keep whole typed nominals.
  if (c.definition.semanticClass === "repeat" && relation === AdviceRelation.After &&
      duration?.quantity && c.amount?.quantity && c.amount.span && !amountOnly &&
      object && unresolvedObjectArgument(object) && !object.components?.length) {
    const bounds = semanticArgumentBounds(parts, argumentStart, objectEnd);
    // Semantic bounds trim punctuation. A registered unit period still
    // belongs to the measured span, including when followed by a comma.
    const end = bounds.endExclusive;
    const amountEnd = end < objectEnd && dottedDoseUnitAt(parts, end - 1) ? end + 1 : end;
    if (bounds.start < end && c.amount.span.end === offset + parts[amountEnd - 1].sourceEnd) {
      const split = partIndexForAbsoluteSourceStart(parts, c.amount.span.start, offset);
      if (split !== undefined && split > bounds.start && split < bounds.endExclusive) {
        const target = argumentFromParts(parts, bounds.start, split, input, AdviceArgumentRole.Object, options);
        if (target?.role === AdviceArgumentRole.Object)
          object = { ...target, span: rangeFor(parts, bounds.start, split, offset) };
      }
    }
  }
  const args = parsedArgs(amountOnly ? undefined : object, finalManner);
  for (const time of typedLocalTimes ?? []) pushArgument(args, time);
  const durationSpan = duration?.span;
  if (typedLocalTimes && duration && !measuredEventOffset &&
      !(durationSpan && c.relationTimes?.some(time => time.role === AdviceArgumentRole.Time && time.span &&
        time.span.start <= durationSpan.start && durationSpan.end <= time.span.end))) pushArgument(args, duration);
  else if (relationHasGrammarFeature(relation, "includeDuration") && duration) pushArgument(args, duration);
  else if (relIndex >= 0 && !conditionalTail) {
    const times = relationTimes;
    if (times) {
      for (const time of times) pushArgument(args, time);
      // A registered Activity keeps its measured displacement as a local
      // Duration sharing the temporal governor; it is not a treatment course.
      if (measuredEventOffset && duration && times.some(time => time.role === AdviceArgumentRole.Activity))
        pushArgument(args, { ...duration, relation });
      // A separate governed course duration follows the complete Time
      // daughter; keep both selected arguments instead of dropping the tail.
      if (duration?.span && duration.relation &&
          relationHasGrammarFeature(duration.relation, "includeDuration") &&
          times.every(time => !time.span || time.span.end <= duration.span!.start))
        pushArgument(args, duration);
      return { args, semanticEnd };
    }
    const relationDuration = relationHasGrammarFeature(relation, "durationComplement")
      ? parseAnyDurationArgument(parts, relIndex + 1, relationTargetEnd, input, offset)
      : undefined;
    const fallbackRole = relation === AdviceRelation.Until ? AdviceArgumentRole.Result
      : relationHasGrammarFeature(relation, "activityFallback") ? AdviceArgumentRole.Activity : undefined;
    const complement = relationDuration ??
      (relationHasSemanticClass(relation, "temporal")
        ? knownTemporalActivity(parts, relIndex + 1, relationTargetEnd, input, options) : undefined) ??
      argumentFromParts(parts, relIndex + 1, relationTargetEnd, input, fallbackRole, options);
    // Complete registered sites retain priority. Only an unresolved locative
    // can compose a separately proven Site with complete Manner/Time daughters.
    if (complement && unresolvedObjectArgument(complement) && relationHasSemanticClass(relation, "locative")) {
      const selected = siteWithTerminalAdjuncts(parts, relIndex + 1, relationTargetEnd, input, offset, options);
      if (selected) {
        // The locative selected the Site daughter; its trailing Time/Manner
        // daughters cannot take ownership of that same governor.
        for (const argument of selected) {
          if (argument.role === AdviceArgumentRole.Site) argument.relation = relation;
          pushArgument(args, argument);
        }
        return { args, semanticEnd };
      }
    }
    const accompaniment = relationHasGrammarFeature(relation, "accompanimentComplement");
    const accompanyingQuantity = !relationDuration && accompaniment
      ? quantifiedEntityArgument(parts, relIndex + 1, relationTargetEnd, input, offset,
          AdviceArgumentRole.Substance, options) : undefined;
    const argument = accompanyingQuantity?.quantity ? accompanyingQuantity : complement;
    if (argument && (accompaniment || argument.role === AdviceArgumentRole.Time &&
        relationHasGrammarFeature(relation, "timeComplement") ||
        (argument.role === AdviceArgumentRole.Activity || argument.role === AdviceArgumentRole.Result) &&
          relationHasSemanticClass(relation, "temporal"))) {
      argument.relation = relation;
      if (argument.role === AdviceArgumentRole.Result)
        argument.span ??= rangeFor(parts, relIndex + 1, relationTargetEnd, offset);
    }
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
    // A complete site and a separately governed duration can both modify
    // this action. Reuse the selected duration when it covers the whole tail.
    if (argument?.role === AdviceArgumentRole.Site && duration?.span &&
        relationHasGrammarFeature(duration.relation, "includeDuration") &&
        duration.span.start === offset + parts[relationTargetEnd]?.sourceStart) {
      const tail = semanticArgumentBounds(parts, relationTargetEnd, segmentEnd);
      if (duration.span.end === offset + parts[tail.endExclusive - 1]?.sourceEnd)
        pushArgument(args, duration);
    }
  }
  return { args, semanticEnd };
};
/** "Swish vigorously for 1 minute": an adverb ends the head, before any relation or measure. */
function mannerBeforeComplements(c: ActionArgumentParseContext): { start: number; argument: AdviceArgument } | undefined {
  const measured = c.duration?.span
    ? partIndexForAbsoluteSourceStart(c.parts, c.duration.span.start, c.offset) ?? c.segmentEnd : c.segmentEnd;
  const end = Math.min(measured, c.relIndex >= 0 ? c.relIndex : c.segmentEnd);
  return end > c.argumentStart
    ? terminalMannerArgument(c.parts, c.argumentStart, end, c.input, c.offset, c.options) : undefined;
}
const CONTAINER_ACTIVITY_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, options, relIndex, duration } = c;
  const measured = duration?.span && duration.quantity
    ? partIndexForAbsoluteSourceStart(parts, duration.span.start, c.offset) : undefined;
  // "For 10 seconds" measures the action itself; it is no activity of its own.
  const measuredComplement = measured === relIndex + 1 &&
    (c.relation === AdviceRelation.After || c.relation === AdviceRelation.Before);
  const elapsed = !measuredComplement && measured !== undefined && (relIndex < 0 ||
    (relationHasGrammarFeature(c.relation, "durationComplement") ||
      relationHasGrammarFeature(c.relation, "includeDuration")) && measured <= relIndex + 1);
  const manner = mannerBeforeComplements(c);
  const headEnd = manner?.start ?? Math.min(relIndex >= 0 ? relIndex : segmentEnd, elapsed ? measured! : segmentEnd);
  const args = parsedArgs(headEnd > argumentStart
    ? argumentFromParts(parts, argumentStart, headEnd, input, AdviceArgumentRole.Container, options) : undefined,
  manner?.argument, elapsed ? duration : undefined);
  let semanticEnd: number | undefined;
  if (relIndex >= 0 && !elapsed) {
    let activityEnd = c.relationTargetEnd;
    for (let index = relIndex + 1; index < activityEnd; index += 1) {
      const current = key(parts[index]);
      if (ACTION_COORDINATION_CONNECTORS.has(current) && index > relIndex + 1) {
        activityEnd = index; semanticEnd = index; break;
      }
    }
    if (duration?.quantity && duration.span && measuredComplement) {
      const after = partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, c.offset);
      if (after !== undefined && after + 1 < activityEnd && key(parts[after]) === "of") {
        const activity = argumentFromParts(parts, after + 1, activityEnd, input, AdviceArgumentRole.Activity, options);
        if (activity) {
          args.push({ ...activity, role: AdviceArgumentRole.Activity, measuredActivity: true,
            quantity: duration.quantity, relation: c.relation,
            span: rangeFor(parts, relIndex + 1, activityEnd, c.offset) });
          return { args, semanticEnd };
        }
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
  const amountIndex = amount?.span ? partIndexForAbsoluteSourceStart(parts, amount.span.start, offset) : undefined;
  const amountEnd = amount?.span ? partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, offset) : undefined;
  const headEnd = relIndex >= 0 ? relIndex : segmentEnd;
  // Leading or trailing measures already fill Amount. Only their remaining
  // nominal fills Theme. A post-destination measure leaves the head intact.
  const themeStart = amountIndex === argumentStart && amountEnd !== undefined
    ? instructionQuantityNominalStart(parts, amountEnd, headEnd) : argumentStart;
  const themeEnd = amountEnd === headEnd && amountIndex !== undefined ? amountIndex : headEnd;
  const theme = themeStart < themeEnd ? argumentFromParts(
    parts, themeStart, themeEnd, input, AdviceArgumentRole.Theme, options) : undefined;
  if (theme) theme.role = AdviceArgumentRole.Theme;
  const args = parsedArgs(theme);
  if (relIndex >= 0) pushArgument(args, argumentFromParts(parts, relIndex + 1,
    amountIndex !== undefined && amountIndex > relIndex ? amountIndex : segmentEnd,
    input, AdviceArgumentRole.Destination, options));
  pushArgument(args, amount);
  return { args };
};
/** Continue after the complete selected Time, including any repeated governor.
 * A separate later relation still owns its own Material complement. */
function relationAfterSelectedTime(
  parts: Lexeme[], times: AdviceArgument[], boundary: number, endExclusive: number,
  offset: number, options?: ParseOptions
): number {
  const span = times[times.length - 1]?.span;
  if (!span || boundary >= endExclusive || span.end <= offset + parts[boundary].sourceStart) return boundary;
  const nextPart = partIndexAfterAbsoluteSourceEnd(parts, span.end, offset, boundary);
  if (nextPart === undefined) return boundary;
  const next = relationIndex(parts, nextPart, endExclusive, options);
  return next >= 0 ? next : endExclusive;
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
      const bounds = semanticArgumentBounds(parts, argumentStart, objectEnd);
      const immediateStart = bounds.endExclusive - 1;
      // Complete selected nominals retain priority over a possible modifier.
      // Otherwise the same lexical Time can follow a complete known object.
      if (!object?.conceptId && !object?.coding && !object?.components &&
          immediateStart > bounds.start && EVENT_TIMING_TOKENS[key(parts[immediateStart])] === EventTiming.Immediate) {
        let nominal = argumentFromParts(parts, bounds.start, immediateStart, input, AdviceArgumentRole.Object, options);
        if (nominal?.role === AdviceArgumentRole.Object && !nominal.conceptId)
          nominal = selectDeterminedAdviceObject(c, nominal, bounds.start, immediateStart);
        const time = nominal && (nominal.conceptId || nominal.coding)
          ? timeArgumentFromParts(parts, immediateStart, bounds.endExclusive, input, true, options, true) : undefined;
        if (time) {
          object = nominal;
          pushArgument(args, { ...time, span: rangeFor(parts, immediateStart, bounds.endExclusive, offset) });
        }
      }
      pushArgument(args, object);
    }
  }
  const amountEnd = amount?.span
    ? partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, offset)
    : undefined;
  // A partitive belongs to the measured object. Keep the amount as the
  // dose candidate and stop its object at the next independent governor.
  const nominalEnd = amountEnd !== undefined && relIndex >= amountEnd ? relIndex : segmentEnd;
  const nominalStart = amountEnd !== undefined && c.definition.semanticClass === "measure"
    ? instructionQuantityNominalStart(parts, amountEnd, nominalEnd) : undefined;
  if (amountEnd !== undefined && nominalStart !== undefined && nominalStart > amountEnd && nominalStart < nominalEnd) {
    const measured = argumentFromParts(parts, nominalStart, nominalEnd, input, AdviceArgumentRole.Theme, options);
    if (measured) {
      measured.role = AdviceArgumentRole.Theme;
      measured.span = rangeFor(parts, nominalStart, nominalEnd, offset);
      pushArgument(args, measured);
      if (nominalEnd === segmentEnd) return { args };
    }
  }
  const tailStart = amountEnd !== undefined
    ? Math.min(segmentEnd, relIndex >= amountEnd ? relIndex + 1 : amountEnd)
    : relIndex >= 0 ? relIndex + 1 : segmentEnd;
  if (tailStart < segmentEnd) {
    const targetEnd = c.relationTargetEnd;
    const times = relationHasGrammarFeature(relation, "timeComplement")
      ? timeArgumentsFromParts(parts, tailStart, segmentEnd, input, offset, relation, targetEnd, options, false, true) : undefined;
    // A selected initial Amount can be followed by a complete registered
    // nominal. Preserve that whole daughter before splitting its relations.
    const completeTail = !times && amountIndex === relIndex + 1 && tailStart === amountEnd
      ? argumentFromParts(parts, tailStart, segmentEnd, input, AdviceArgumentRole.Material, options) : undefined;
    if (completeTail?.conceptId) {
      pushArgument(args, completeTail);
      return { args };
    }
    if (times || relationHasSemanticClass(relation, "locative") || relationHasSemanticClass(relation, "accompaniment")) {
      if (times) for (const time of times) pushArgument(args, time);
      // The same bounded complement walk owns Material-first and Time-first
      // preparations, with complete registered nominals retaining precedence.
      let materialIndex = times
        ? relationAfterSelectedTime(parts, times, targetEnd, segmentEnd, offset, options) : relIndex;
      while (materialIndex < segmentEnd) {
        const materialRelation = actionArgumentRelation(key(parts[materialIndex])) ??
          (materialIndex === relIndex ? relation : undefined);
        const nominal = relationHasSemanticClass(materialRelation, "locative") ||
          relationHasSemanticClass(materialRelation, "accompaniment");
        const temporal = relationHasGrammarFeature(materialRelation, "timeComplement");
        if (!nominal && !temporal) break;
        const next = relationIndex(parts, materialIndex + 1, segmentEnd, options);
        // Only an apparent internal relation needs this whole-nominal probe.
        // The complete selected provider retains priority over decomposition.
        const selected = nominal && next >= 0
          ? argumentFromParts(parts, materialIndex + 1, segmentEnd, input, AdviceArgumentRole.Material, options)
          : undefined;
        const complete = selected?.conceptId ? selected : undefined;
        let materialEnd = complete ? segmentEnd : next >= 0 ? next : segmentEnd;
        let alternativeMembers: Array<{ start: number; end: number; connector: string }> | undefined;
        let memberStart = materialIndex + 1, connector = "", sameRelation = true;
        let separateGovernor = false;
        // A repeated governor can coordinate vehicles with AND as well as OR.
        // Keep the complete opaque extent of an existing mixed-relation choice.
        while (nominal && !complete && materialEnd < segmentEnd) {
          const kind = coordinationConnectorKind(key(parts[materialEnd - 1]));
          if (kind === "unknown") break;
          const nextRelation = actionArgumentRelation(key(parts[materialEnd]));
          if (kind === "conjunction" && relationHasGrammarFeature(nextRelation, "timeComplement")) {
            // A repeated With may introduce a meal instead of another
            // vehicle. Reuse the complete Time daughter before grouping
            // material members under their shared relation.
            const timeOnly = !relationHasSemanticClass(nextRelation, "locative") &&
              !relationHasSemanticClass(nextRelation, "accompaniment");
            const following = timeOnly ? -1 : relationIndex(parts, materialEnd + 1, segmentEnd, options);
            if (timeOnly || timeArgumentsFromParts(parts, materialEnd + 1, segmentEnd, input, offset,
                nextRelation, following >= 0 ? following : segmentEnd, options, false, true)?.length) {
              separateGovernor = materialEnd + 1 < segmentEnd;
              break;
            }
          }
          if (!relationHasSemanticClass(nextRelation, "locative") &&
              !relationHasSemanticClass(nextRelation, "accompaniment")) break;
          if (kind === "conjunction" && nextRelation !== materialRelation) {
            separateGovernor = materialEnd + 1 < segmentEnd;
            break;
          }
          sameRelation = sameRelation && nextRelation === materialRelation;
          if (!alternativeMembers) alternativeMembers = [];
          alternativeMembers.push({ start: memberStart, end: materialEnd - 1, connector });
          connector = key(parts[materialEnd - 1]);
          memberStart = materialEnd + 1;
          const following = relationIndex(parts, memberStart, segmentEnd, options);
          materialEnd = following >= 0 ? following : segmentEnd;
        }
        // AND connects separate governors. Keep the cursor on the next
        // governor but end the nominal before the connective.
        const nominalEnd = separateGovernor ? materialEnd - 1 : materialEnd;
        if (alternativeMembers) alternativeMembers.push({ start: memberStart, end: nominalEnd, connector });
        const materialTimes = !complete && temporal
          ? timeArgumentsFromParts(parts, materialIndex + 1, segmentEnd, input, offset,
              materialRelation, materialEnd, options, false, true) : undefined;
        if (materialTimes) {
          for (const time of materialTimes) pushArgument(args, time);
          materialEnd = relationAfterSelectedTime(parts, materialTimes, materialEnd, segmentEnd, offset, options);
        } else {
          // An unselected temporal tail stays with the existing frame fallback.
          if (!nominal) break;
          // The selected initial Amount already owns this source extent.
          // Only its residual nominal can also fill this bounded Material.
          const materialStart = !complete && amountIndex === materialIndex + 1 &&
              amountEnd !== undefined && amountEnd <= nominalEnd ? amountEnd : materialIndex + 1;
          if (materialStart < nominalEnd) {
            const coordinated = alternativeMembers && sameRelation
              ? coordinatedTypedArgumentFromParts(parts, materialStart, nominalEnd, input, options, alternativeMembers)
              : undefined;
            const material = complete ?? coordinated ?? argumentFromParts(parts, materialStart, nominalEnd,
              input, AdviceArgumentRole.Material, options);
            if (!material) break;
            const bounds = semanticArgumentBounds(parts, materialStart, nominalEnd);
            pushArgument(args, { ...material, relation: materialRelation,
              span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) });
          }
        }
        materialIndex = materialEnd;
      }
      if (materialIndex > targetEnd)
        return { args, tailRelationIndex: materialIndex < segmentEnd ? materialIndex : -1 };
    } else if (relation === AdviceRelation.Until) {
      const result = argumentFromParts(parts, tailStart, targetEnd, input, AdviceArgumentRole.Result, options);
      if (result) pushArgument(args, { ...result, relation, span: rangeFor(parts, tailStart, targetEnd, offset) });
    } else {
      const tail = argumentFromParts(parts, tailStart, segmentEnd, input, AdviceArgumentRole.Material, options);
      if (tail && relationHasSemanticClass(relation, "locative")) {
        const bounds = semanticArgumentBounds(parts, tailStart, segmentEnd);
        pushArgument(args, { ...tail, relation,
          span: rangeFor(parts, bounds.start, bounds.endExclusive, offset) });
      } else if (relationHasGrammarFeature(relation, "accompanimentComplement") || tail?.conceptId) pushArgument(args, tail);
    }
  }
  return { args };
};
const AMOUNT_MATERIAL_DESTINATION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const { parts, argumentStart, segmentEnd, input, offset, options, relIndex, relation, relationTargetEnd, amount } = c;
  const args = parsedArgs(amount);
  const amountEnd = amount?.span
    ? partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, offset)
    : undefined;
  const materialStart = instructionQuantityNominalStart(parts, amountEnd ?? argumentStart, segmentEnd);
  const materialEnd = relIndex >= materialStart ? relIndex : segmentEnd;
  if (materialStart < materialEnd) pushArgument(args, argumentFromParts(
    parts, materialStart, materialEnd, input, AdviceArgumentRole.Material, options
  ));
  let targetIndex = c.conditionalTail ? -1 : relIndex;
  let targetEnd = relationTargetEnd;
  let targetRelation = relation;
  let tailRelationIndex: number | undefined;
  while (targetIndex >= 0 && targetIndex + 1 < targetEnd) {
    let times = relationHasGrammarFeature(targetRelation, "timeComplement")
      ? timeArgumentsFromParts(parts, targetIndex + 1, targetEnd, input, offset, targetRelation, targetEnd, options, false, targetRelation === AdviceRelation.Until) : undefined;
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
const AMOUNT_DURATION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  const temporalTarget = !c.relationTimes && c.relIndex >= 0 &&
      (c.relation === AdviceRelation.Until || relationHasGrammarFeature(c.relation, "activityFallback"))
    ? argumentFromParts(c.parts, c.relIndex + 1, c.relationTargetEnd, c.input,
        c.relation === AdviceRelation.Until ? AdviceArgumentRole.Result : AdviceArgumentRole.Activity, c.options)
    : undefined;
  if (temporalTarget) {
    temporalTarget.relation = c.relation;
    temporalTarget.span = rangeFor(c.parts, c.relIndex + 1, c.relationTargetEnd, c.offset);
  }
  const manner = mannerBeforeComplements(c);
  return { args: parsedArgs(c.amount, manner?.argument, c.duration, c.accompaniment, temporalTarget, ...(c.relationTimes ?? [])) };
};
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
  // A measured modifier of a complete medication dose noun names its Time,
  // not a period for which the action is held. The selected duration supplies
  // the measurement; the existing nominal walk must own every other token.
  if (c.definition.argumentParserConfig?.medicationConditionEffect && duration?.span && duration.quantity &&
      !duration.relation && durationIndex !== undefined && durationIndex >= argumentStart &&
      (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) &&
      relIndex > durationIndex && !c.conditionalTail) {
    const measured = eventOffsetQuantityAt({ tokens: parts, options, limit: relIndex }, durationIndex);
    const durationEnd = partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset);
    // Strict comparisons name a dose target rather than an executable offset.
    // Reuse their selected complete duration without weakening its boundary.
    const measuredMinutes = measured?.minutes ?? (measured && !duration.quantity.range &&
      (measured.comparator === ">" || measured.comparator === "<")
        ? eventOffsetMinutes(measured.value, measured.unit) : undefined);
    if (measured && measuredMinutes !== undefined && measured.next === relIndex && durationEnd === relIndex) {
      const text = sourceFor(parts, argumentStart, segmentEnd, input);
      const complete = resolveMedicationInstructionConcept(text, options) ??
        resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, segmentEnd), options);
      if (complete) return { ownsFrameRelation: true, args: [{ ...argumentFromConceptDefinition(complete, text),
        span: rangeFor(parts, argumentStart, segmentEnd, offset) }] };
      const words = parts.slice(argumentStart, durationIndex).concat(parts.slice(relIndex, segmentEnd)).map(key);
      const slot: MedicationDoseSlotEventSelection = {};
      let completeSlot = medicationDoseSlotNominalEnd(words, options, true, slot) === words.length;
      let clockQualified = false;
      if (!completeSlot) {
        // One clock can qualify the same measured dose noun. Require the
        // ordinary slot grammar to license the entire remainder, including
        // its dose head, event and governor.
        for (let index = argumentStart; index < durationIndex; index++) {
          const clock = parseClockAt(parts, index, durationIndex);
          if (!clock) continue;
          const rest = words.slice();
          rest.splice(index - argumentStart, clock.tokens.length);
          completeSlot = medicationDoseSlotNominalEnd(rest, options, true, slot) === rest.length;
          clockQualified = completeSlot;
          break;
        }
      }
      const eventWords = parts.slice(relIndex + 1, segmentEnd).map(key);
      const event = resolveEventTimingExpression(eventWords);
      const related = event && relatedEventTimingExpression(eventWords.slice(0, event.length), c.relation);
      const dose = getMedicationInstructionConcept("medication-dose");
      if (completeSlot && slot.timing && !slot.restrictive &&
          slot.relation === c.relation && related && event && dose) {
        const eventEnd = relIndex + 1 + event.length;
        const quantity = measured.bound
          ? { ...duration.quantity, comparator: measured.bound === "minimum" ? ">=" as const : "<=" as const }
          : duration.quantity;
        return { ownsFrameRelation: true, args: [
          { role: AdviceArgumentRole.Object, text,
            ...(clockQualified ? { normalized: sourceFor(parts, argumentStart, durationIndex, input) }
              : { normalized: dose.display, i18n: { en: dose.display, ...dose.i18n } }),
            span: rangeFor(parts, argumentStart, segmentEnd, offset) },
          { role: AdviceArgumentRole.Time, text: sourceFor(parts, durationIndex, eventEnd, input),
            normalized: event.timing, relation: c.relation, quantity,
            span: rangeFor(parts, durationIndex, eventEnd, offset) }
        ] };
      }
    }
  }
  // Communication measures immediately preceding a temporal governor
  // describe the offset of the call, not its duration.
  if (c.definition.semanticClass === "communicate" && duration?.quantity && !duration.relation &&
      duration.span && durationIndex !== undefined && !c.conditionalTail &&
      (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) &&
      partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset) === relIndex &&
      relIndex + 1 < segmentEnd && c.relationTargetEnd === segmentEnd) {
    const object = durationIndex > argumentStart
      ? argumentFromParts(parts, argumentStart, durationIndex, input, AdviceArgumentRole.Object, options) : undefined;
    return { ownsFrameRelation: true, tailRelationIndex: -1, args: parsedArgs(object, {
      role: AdviceArgumentRole.Time, relation: c.relation, quantity: duration.quantity,
      text: sourceFor(parts, durationIndex, segmentEnd, input), span: rangeFor(parts, durationIndex, segmentEnd, offset)
    }) };
  }
  // "Hold metformin 2 days before surgery" says when the hold begins. It is
  // not a hold for two days.
  if (c.definition.argumentParserConfig?.medicationConditionEffect && duration?.quantity && !duration.relation &&
      duration.span && durationIndex !== undefined && !c.conditionalTail &&
      (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) &&
      partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset) === relIndex &&
      relIndex + 1 < segmentEnd && c.relationTargetEnd === segmentEnd) {
    const event = eventTimingExpressionAt(parts, relIndex + 1);
    const target: AdviceArgument | undefined = event
      ? relIndex + 1 + event.length === segmentEnd ? {
        role: AdviceArgumentRole.Time, text: sourceFor(parts, durationIndex, segmentEnd, input),
        normalized: event.timing, span: rangeFor(parts, durationIndex, segmentEnd, offset)
      } : undefined
      : knownTemporalActivity(parts, relIndex + 1, segmentEnd, input, options) ??
        argumentFromParts(parts, relIndex + 1, segmentEnd, input, AdviceArgumentRole.Activity, options);
    if (event ? target : target?.role === AdviceArgumentRole.Activity) {
      const object = durationIndex > argumentStart
        ? argumentFromParts(parts, argumentStart, durationIndex, input, AdviceArgumentRole.Object, options) : undefined;
      if (object) {
        const words = parts.slice(argumentStart, durationIndex).map(key);
        const slot: MedicationDoseSlotEventSelection = {};
        if (medicationDoseSlotNominalEnd(words, options, true, slot) === words.length)
          object.i18n = selectedDoseSlotObjectLabels(slot, object.text);
      }
      return { ownsFrameRelation: true, tailRelationIndex: -1, args: parsedArgs(object, {
        ...target!, relation: c.relation, quantity: duration.quantity,
        span: event ? target!.span : rangeFor(parts, relIndex + 1, segmentEnd, offset)
      }) };
    }
  }
  // A complete event followed by its ungoverned duration is one measured
  // target Time. An explicit For-duration and a quantity-first nominal retain
  // their existing duration/nominal owners.
  const eventFirstTime = c.definition.argumentParserConfig?.medicationConditionEffect &&
    duration?.quantity && duration.span && !duration.relation && durationIndex !== undefined &&
    relIndex >= argumentStart && durationIndex > relIndex + 1 && !c.conditionalTail &&
    (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After) &&
    partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset) === c.relationTargetEnd
      ? timeArgumentFromParts(parts, relIndex + 1, durationIndex, input, true, options, true, c.relation)
      : undefined;
  let objectEnd = durationIndex !== undefined ? durationIndex : segmentEnd;
  if (relIndex >= argumentStart && relIndex < objectEnd) objectEnd = relIndex;
  // Temporal relation daughters belong to the same action. When an opaque
  // day/calendar qualifier is not executable, keep it as an editable Time
  // argument rather than rendering an unconditional withholding directive.
  let localTime = eventFirstTime ? { ...eventFirstTime,
    text: sourceFor(parts, relIndex, c.relationTargetEnd, input),
    quantity: duration?.quantity, span: rangeFor(parts, relIndex, c.relationTargetEnd, offset) }
    : relIndex >= argumentStart && relIndex + 1 < segmentEnd &&
    (!duration || durationIndex !== undefined && durationIndex >= c.relationTargetEnd) && !c.conditionalTail
      ? relationHasGrammarFeature(c.relation, "timeComplement")
        ? timeArgumentFromParts(parts, relIndex + 1, c.relationTargetEnd, input, true, options, true) ??
          argumentFromParts(parts, relIndex + 1, c.relationTargetEnd, input,
            c.relation === AdviceRelation.Until ? AdviceArgumentRole.Result : AdviceArgumentRole.Time, options)
        // A temporal event nominal remains an Activity; it never becomes an
        // executable clock or steals its governor's preceding object.
        : relationHasSemanticClass(c.relation, "temporal") &&
            relationHasGrammarFeature(c.relation, "activityFallback")
          ? knownTemporalActivity(parts, relIndex + 1, c.relationTargetEnd, input, options)
          : undefined
      : undefined;
  if (localTime?.role === AdviceArgumentRole.Time &&
      weekdayNominalAt({ tokens: parts, options, limit: c.relationTargetEnd }, relIndex + 1)?.end === c.relationTargetEnd) {
    localTime.span = rangeFor(parts, relIndex + 1, c.relationTargetEnd, offset);
  }
  // The typed local daughter owns its governor even when its registered role
  // is Activity or Result; the preceding nominal does not inherit that relation.
  if (localTime) localTime.relation = c.relation;
  let localTimes: AdviceArgument[] | undefined;
  let selectedDoseSlot: MedicationDoseSlotEventSelection | undefined;
  if (!localTime && c.definition.argumentParserConfig?.medicationConditionEffect &&
      !(c.definition.semanticClass === "avoidance" && objectEnd === argumentStart + 1 &&
        resolveMedicationInstructionConcept(key(parts[argumentStart]), options)?.role === AdviceArgumentRole.Substance)) {
    selectedDoseSlot = {};
    const nominalEnd = medicationDoseSlotNominalEnd(parts.slice(argumentStart, objectEnd).map(key), options, false, selectedDoseSlot);
    const timeStart = argumentStart + (nominalEnd ?? 0);
    const whole = timeArgumentFromParts(parts, timeStart, objectEnd, input, true, options, true);
    const times = whole ? [{ ...whole, span: rangeFor(parts, timeStart, objectEnd, offset) }]
      : timeArgumentsFromParts(parts, timeStart, objectEnd, input, offset,
        undefined, objectEnd, options, true, true);
    // A complete dose noun or the existing omitted-medication target precedes
    // its calendar daughters. Physical objects cannot pass this temporal proof.
    if (times?.length && times.every(argument => argument.role === AdviceArgumentRole.Time)) {
      localTimes = times;
      objectEnd = timeStart;
    }
  }
  if (duration && relationHasGrammarFeature(c.relation, "includeDuration")) duration.relation ??= c.relation;
  let object = objectEnd > argumentStart
    ? argumentFromParts(parts, argumentStart, objectEnd, input,
      c.definition.argumentParser === "bare-duration" ? undefined : AdviceArgumentRole.Object, options)
    : undefined;
  if (!selectedDoseSlot && object && unresolvedObjectArgument(object) &&
      c.definition.argumentParserConfig?.medicationConditionEffect) {
    // A governed Time ("on dialysis days") already closed this same dose nominal.
    const words = parts.slice(argumentStart, objectEnd).map(key), slot: MedicationDoseSlotEventSelection = {};
    if (medicationDoseSlotNominalEnd(words, options, true, slot) === words.length) selectedDoseSlot = slot;
  }
  if (object && unresolvedObjectArgument(object) && selectedDoseSlot?.timing) {
    // The existing nominal walk proved the whole single slot. Preserve its
    // registered labels here; exact configured objects and opaque qualifiers
    // never borrow a contained event for translation.
    const labels = selectedDoseSlotObjectLabels(selectedDoseSlot, object.text);
    const dose = labels && !selectedDoseSlot.restrictive && getMedicationInstructionConcept("medication-dose");
    if (labels && (dose || selectedDoseSlot.restrictive)) object = {
      ...(dose ? argumentFromConceptDefinition(dose, object.text) : object),
      normalized: selectedDoseSlot.restrictive ? object.normalized : labels.en ?? object.normalized,
      i18n: { ...labels },
      span: rangeFor(parts, argumentStart, objectEnd, offset)
    };
  }
  if (object?.role === AdviceArgumentRole.Object)
    object = selectDeterminedAdviceObject(c, object, argumentStart, objectEnd);
  // A declared compound head may have consumed its own nominal. Recover it
  // only from an already registered same-action prefix and registered nominal
  // suffix; a bare head or an explicit complement never gains another target.
  const manner = object?.role === AdviceArgumentRole.Manner ? object : undefined;
  const implicitConcept = (!object || manner) && c.definition.argumentParserConfig?.implicitMatchedConcept;
  if (implicitConcept) {
    const matched = sourceFor(parts, c.actionIndex, argumentStart, input);
    for (const alias of c.definition.aliases ?? []) {
      if (alias.length >= matched.length ||
          matched.slice(0, alias.length).toLowerCase() !== alias.toLowerCase() ||
          resolveMedicationInstructionAction(alias, options)?.code !== c.definition.code) continue;
      const text = matched.slice(alias.length).trim();
      const nominal = internalArgument(text, text, options) ?? codingFromSite(text, options);
      if (nominal?.conceptId !== implicitConcept) continue;
      const end = rangeFor(parts, c.actionIndex, argumentStart, offset).end;
      object = { ...nominal, span: { start: end - text.length, end } };
      if (nominal.role === AdviceArgumentRole.Site && nominal.i18n) {
        const provider = getInstructionActionLocaleAdapter(inferMedicationLocale(text, options?.locale ?? "en"));
        const label = nominal.i18n[provider.locale];
        const matchedLabel = label && provider.matchedSiteObject?.(text, label);
        if (matchedLabel && matchedLabel !== label)
          object.i18n = { ...nominal.i18n, [provider.locale]: matchedLabel };
      }
      break;
    }
  }
  if (object && c.definition.argumentParserConfig?.medicationConditionEffect) {
    const measured = quantifiedEntityArgument(parts, argumentStart, objectEnd, input, offset,
      AdviceArgumentRole.Object, options, object);
    if (measured?.quantity && (measured.conceptId === "medication-dose" || measured.conceptId === "product")) {
      object = measured;
    }
  }
  return { args: parsedArgs(object, object !== manner ? manner : undefined, eventFirstTime ? undefined : duration, localTime, ...(localTimes ?? [])),
    ...(eventFirstTime ? { ownsFrameRelation: true } : {}) };
};
function configuredConceptIndex(parts: Lexeme[], start: number, end: number,
  concepts: readonly string[] | undefined): number {
  if (!concepts?.length) return -1;
  for (let index = start; index < end; index += 1) {
    if (concepts.indexOf(key(parts[index])) >= 0) return index;
  }
  return -1;
}
function quantifiedEntityArgument(
  parts: Lexeme[],
  start: number,
  end: number,
  input: string,
  offset: number,
  role: AdviceArgumentRole,
  options?: ParseOptions,
  selectedNominal?: AdviceArgument
): AdviceArgument | undefined {
  if (end <= start) return undefined;
  const quantity = parseQuantityArgument(parts, start, end, input, offset, options);
  let entity: AdviceArgument | undefined;
  if (quantity?.span) {
    const quantityStart = partIndexForAbsoluteSourceStart(parts, quantity.span.start, offset);
    const quantityEnd = partIndexAfterAbsoluteSourceEnd(parts, quantity.span.end, offset);
    if (quantityStart !== undefined && quantityStart > start) {
      const prefix = quantityStart === start + 1 ? key(parts[start]) : undefined;
      const determinerOnly = prefix !== undefined && INSTRUCTION_NOMINAL_ARTICLES.has(prefix);
      if (!determinerOnly) entity = argumentFromParts(parts, start, quantityStart, input, role, options);
    }
    if (!entity && quantityEnd !== undefined && quantityEnd < end) {
      const nominalStart = instructionQuantityNominalStart(parts, quantityEnd, end);
      entity = argumentFromParts(parts, nominalStart, end, input, role, options);
    }
  } else {
    entity = selectedNominal ?? argumentFromParts(parts, start, end, input, role, options);
  }
  const text = trimSemanticText(sourceFor(parts, start, end, input));
  if (!entity && !quantity) return undefined;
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
  result.role = role;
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
  relation: AdviceRelation | undefined, options?: ParseOptions, duration?: AdviceArgument
): AdviceArgument | undefined {
  if (!relationHasSemanticClass(relation, "accompaniment")) return undefined;
  const durationStart = duration?.span
    ? partIndexForAbsoluteSourceStart(parts, duration.span.start, offset) : undefined;
  // The selected duration is a separate daughter, not part of the material nominal.
  if (durationStart !== undefined && start <= durationStart && durationStart < end) end = durationStart;
  const nominal = argumentFromParts(parts, start, end, input, AdviceArgumentRole.Substance, options);
  const companion = quantifiedEntityArgument(parts, start, end, input, offset,
    nominal?.role ?? AdviceArgumentRole.Substance, options, nominal);
  if (!companion || quantityOnlyInstructionArgument(companion)) return undefined;
  companion.relation = relation;
  return companion;
}

/** A dose-defining measured action may use its present material as the
 * dose while retaining that quantity on the companion. Excluded material
 * and instruments keep their own quantities. */
function doseDefiningAccompaniment(definition: ActionDefinition, argument?: AdviceArgument): boolean {
  return Boolean(definition.definesDose &&
    (definition.argumentParser === "amount-duration" || definition.argumentParser === "site-relation") &&
    argument?.quantity && argument.relation === AdviceRelation.With &&
    (argument.role === AdviceArgumentRole.Substance || argument.role === AdviceArgumentRole.Material));
}

function trailingTimeArgument(
  parts: Lexeme[],
  start: number,
  end: number,
  input: string,
  options?: ParseOptions, governorIndex = -1, governingRelation?: AdviceRelation, offset = 0,
  duration?: AdviceArgument
): { start: number; argument: AdviceArgument; otherLimits?: AdviceArgument[]; ownsGovernors?: true } | undefined {
  const bounds = semanticArgumentBounds(parts, start, end);
  start = bounds.start;
  end = bounds.endExclusive;
  for (let index = start; index < end; index += 1) {
    const canonical = parts.slice(index, end).map((part) => key(part));
    const declared = internalArgument(
      canonical.join(" "), trimSemanticText(sourceFor(parts, index, end, input)), options
    );
    if (declared?.role === AdviceArgumentRole.Time) {
      return { start: index, argument: declared };
    }
    if (index === start && (declared || isMedicationDoseSlotNominal(canonical, options))) return undefined;
    const governor = governorIndex >= start && governorIndex < index &&
      parts.slice(governorIndex + 1, index).every(part => EVENT_ARTICLE_TOKENS.has(key(part)))
      ? governingRelation : undefined;
    // A complete governed clock list is one Time. A later suffix must not
    // strand the first clock and its connector on the Object.
    if (governor !== undefined && relationHasGrammarFeature(governor, "timeComplement") &&
        canonical.some(word => isClockListSeparator(word) || coordinationConnectorKind(word) === "disjunction")) {
      const clocks = referenceClocksAt(parts, index, input, offset, options, false, end);
      // Relative limits can each supply a governor. A complete conjunction
      // keeps each typed limit, a disjunction keeps its single choice.
      if (index === governorIndex + 1 && (governor === AdviceRelation.Before || governor === AdviceRelation.After)) {
        const measure = duration?.span && !duration.relation &&
          partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, offset) === governorIndex
          ? duration.quantity : undefined;
        const choice = referenceClocksAt(parts, governorIndex, input, offset, options, true, undefined, measure);
        if (choice?.extent === end && (choice.args.length > 1 || !choice.args[0].relation))
          return { start: governorIndex, argument: choice.args[0], ownsGovernors: true,
            otherLimits: choice.args.length > 1 ? choice.args.slice(1) : undefined };
      }
      if (clocks?.extent === end && clocks.args.length === 1)
        return { start: index, argument: clocks.args[0] };
      // Resolve every clock or named event in the coordinated complement
      // before a shorter suffix strands a preceding member inside the Object.
      const members = argumentCoordinationMembers(parts, index, end);
      if (members.length > 1 && members.every(member => {
        const lead = resolveActionRelationSurfaceByGrammarFeature(key(parts[member.start]), "timeComplement");
        const start = member.start + (lead ? 1 : 0);
        if (start >= member.end) return false;
        const clock = parseClockAt(parts, start);
        if (clock && start + clock.tokens.length === member.end) return true;
        const event = eventTimingExpressionAt(parts, start);
        return event && start + event.length === member.end;
      })) {
        const times = timeArgumentsFromParts(parts, index, end, input, offset, governor, end, options, true, true);
        if (times?.length && times[times.length - 1].span?.end === offset + parts[end - 1].sourceEnd)
          return { start: index, argument: times[0], ownsGovernors: true,
            otherLimits: times.length > 1 ? times.slice(1) : undefined };
      }
    }
    const time = timeArgumentFromParts(parts, index, end, input, true, options, true, governor);
    if (time) return { start: index, argument: time.quantity
      ? { ...time, span: rangeFor(parts, index, end, offset) } : time };
  }
  return undefined;
}

const OBJECT_TIME_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
  // A terminal, governed duration closes the preceding temporal complement.
  // A measured lead before the event remains part of the time itself.
  let followingDuration: AdviceArgument | undefined;
  let timeEnd = c.segmentEnd;
  if (c.relIndex >= c.argumentStart && c.relationTargetEnd < c.segmentEnd &&
      relationHasGrammarFeature(c.relation, "timeComplement") &&
      actionArgumentRelation(key(c.parts[c.relationTargetEnd])) === AdviceRelation.For) {
    const duration = c.duration?.span?.start === c.offset + c.parts[c.relationTargetEnd].sourceStart
      ? c.duration : durationArgumentAt(c.parts, c.relationTargetEnd, c.segmentEnd, c.input, c.offset);
    if (duration?.span?.end === c.offset + c.parts[c.segmentEnd - 1].sourceEnd) {
      followingDuration = { ...duration, relation: AdviceRelation.For };
      timeEnd = c.relationTargetEnd;
    }
  } else if (c.duration?.relation === AdviceRelation.For && c.duration.span &&
      c.duration.span.end === c.offset + c.parts[c.segmentEnd - 1].sourceEnd &&
      (c.relation === AdviceRelation.After || c.relation === AdviceRelation.Before)) {
    const lead = partIndexForAbsoluteSourceStart(c.parts, c.duration.span.start, c.offset);
    if (lead !== undefined && lead > c.relationTargetEnd) {
      followingDuration = c.duration;
      timeEnd = lead;
    }
  }
  // A mixed measure can contain a relation of its own (minutes to hours).
  // The governor of the clock list starts after the complete duration.
  const measuredEnd = c.duration?.span && !c.duration.relation
    ? partIndexAfterAbsoluteSourceEnd(c.parts, c.duration.span.end, c.offset) : undefined;
  const governor = measuredEnd !== undefined && measuredEnd < timeEnd && c.relIndex < measuredEnd &&
    c.duration?.span && c.relIndex >= c.argumentStart &&
    c.parts[c.relIndex].sourceStart + c.offset >= c.duration.span.start ? measuredEnd : c.relIndex;
  let time = trailingTimeArgument(c.parts, c.argumentStart, timeEnd, c.input, c.options,
    governor, governor === c.relIndex ? c.relation : actionArgumentRelation(key(c.parts[governor])), c.offset, c.duration);
  let selectedDuration = time ? followingDuration : undefined;
  let ownsTemporalTail = selectedDuration !== undefined;
  if (time && (!time.argument.quantity || time.otherLimits) && c.duration?.span &&
      (!followingDuration || !c.duration.relation)) {
    const measuredRelationIndex = partIndexAfterAbsoluteSourceEnd(c.parts, c.duration.span.end, c.offset);
    const relationToken = measuredRelationIndex === undefined ? undefined : c.parts[measuredRelationIndex];
    const measuredRelation = relationToken ? actionArgumentRelation(key(relationToken)) : undefined;
    const start = partIndexForAbsoluteSourceStart(c.parts, c.duration.span.start, c.offset);
    const event = timeArgumentFromParts(c.parts, time.start, timeEnd, c.input, true, c.options);
    if ((time.otherLimits || time.argument.clockAlternatives?.length) && start !== undefined && start >= c.argumentStart &&
        measuredRelationIndex === time.start && time.argument.span && (c.duration.quantity || !c.duration.relation)) {
      // The clock list already distributed the offset within its governor.
      // Extend only the first surface range to include the written measure.
      if (c.duration.relation) selectedDuration = c.duration;
      else {
        const span = { start: c.duration.span.start, end: time.argument.span.end };
        const text = c.input.slice(span.start - c.offset, span.end - c.offset);
        // A mixed-unit lead has no single quantity, but the selected
        // clock remains structured just like the subsequent limits.
        time.argument = { ...time.argument, text, span };
      }
      time.start = start;
    } else if (measuredRelationIndex !== undefined && measuredRelationIndex < time.start &&
        (measuredRelation === AdviceRelation.Before || measuredRelation === AdviceRelation.After ||
          (c.duration.relation === AdviceRelation.For && measuredRelation !== undefined &&
            relationHasGrammarFeature(measuredRelation, "timeComplement"))) &&
        c.parts.slice(measuredRelationIndex + 1, time.start).every(part => EVENT_ARTICLE_TOKENS.has(key(part))) &&
        (time.argument.conceptId || event) && start !== undefined && start >= c.argumentStart) {
      // A Duration that already owns a governor keeps its whole span. A bare
      // measure instead belongs to the relative Time, including any range.
      if (c.duration.relation) {
        selectedDuration = c.duration;
        time = { start, argument: { ...time.argument, relation: measuredRelation,
          span: time.argument.span ?? rangeFor(c.parts, time.start, timeEnd, c.offset) } };
      } else {
        const text = sourceFor(c.parts, start, timeEnd, c.input);
        const span = rangeFor(c.parts, start, timeEnd, c.offset);
        time = { start, argument: c.duration.quantity
          ? { ...time.argument, relation: measuredRelation, quantity: c.duration.quantity,
              ...(event ? { normalized: event.normalized } : {}), text, span }
          // Advice quantities have one unit. A mixed-unit range retains its whole
          // authored Time instead of assigning either endpoint to that one unit.
          : { role: AdviceArgumentRole.Time, relation: measuredRelation, text, span } };
      }
      ownsTemporalTail = true;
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
        c.duration.span.start === c.offset + first.sourceStart) {
      // A repeat can place its complete Amount after the elapsed Time.
      // Both selected spans must be adjacent and exhaust the complement.
      const amountStart = c.definition.semanticClass === "repeat" && c.relation === AdviceRelation.After &&
        c.relIndex === c.argumentStart && c.relationTargetEnd === c.segmentEnd &&
        c.amount?.quantity && c.amount.span && c.amount.span.end === c.offset + last.sourceEnd
        ? partIndexForAbsoluteSourceStart(c.parts, c.amount.span.start, c.offset) : undefined;
      if (c.duration.span.end === c.offset + last.sourceEnd ||
          amountStart !== undefined && amountStart > bounds.start &&
          c.duration.span.end === c.offset + c.parts[amountStart - 1].sourceEnd &&
          !resolveMedicationInstructionConcept(c.duration.text, c.options) &&
          !resolveMedicationInstructionConcept(sourceFor(c.parts, c.argumentStart, bounds.endExclusive, c.input), c.options))
        time = { start: bounds.start, argument: { ...c.duration, role: AdviceArgumentRole.Time, relation: c.relation } };
    }
  }
  // "Rotate sites every 3 days": the closing recurrence is when, not what.
  if (!c.definition.administrationMethod && c.relIndex < c.argumentStart)
    for (let start = c.argumentStart + 1; start < c.segmentEnd; start++)
      if ((!time || start < time.start) && cadenceNominalEnd({ tokens: c.parts, options: c.options }, start) === c.segmentEnd) {
        const span = rangeFor(c.parts, start, c.segmentEnd, c.offset);
        time = { start, argument: { role: AdviceArgumentRole.Time, span, text: c.input.slice(span.start - c.offset, span.end - c.offset) } };
        break;
      }
  // The Duration parser has already attached the governor. Split only a
  // complete terminal span, never a relative Time or part of a longer Object.
  const terminalDuration = !time && c.relIndex >= c.argumentStart && c.relation === AdviceRelation.For &&
    c.duration?.relation === c.relation && c.duration.span &&
    c.duration.span.start === c.offset + c.parts[c.relIndex].sourceStart &&
    c.duration.span.end === c.offset + c.parts[c.segmentEnd - 1].sourceEnd ? c.duration : undefined;
  const timeRelation = time && c.relIndex >= c.argumentStart && c.relIndex < time.start &&
    relationHasGrammarFeature(c.relation, "timeComplement") &&
    c.parts.slice(c.relIndex + 1, time.start).every(part => EVENT_ARTICLE_TOKENS.has(key(part)));
  const objectEnd = Math.min(c.separableParticleIndex ?? c.segmentEnd,
    timeRelation || terminalDuration ? c.relIndex : time?.start ?? c.segmentEnd);
  const object = objectEnd > c.argumentStart
    ? argumentFromParts(c.parts, c.argumentStart, objectEnd, c.input, AdviceArgumentRole.Object, c.options)
    : undefined;
  // The selected Amount owns this whole nominal. Keep complete registered
  // objects and any additional target wording; only its untyped copy is empty.
  const amountOnly = object?.role === AdviceArgumentRole.Object && !object.conceptId &&
    !object.coding && !object.codings?.length && !object.i18n && c.amount?.quantity && c.amount.span &&
    c.amount.span.start === c.offset + c.parts[c.argumentStart]?.sourceStart &&
    c.amount.span.end === c.offset + c.parts[objectEnd - 1]?.sourceEnd;
  const args = parsedArgs(amountOnly ? undefined : object, selectedDuration ?? terminalDuration,
    time && timeRelation ? { ...time.argument, relation: c.relation } : time?.argument);
  if (time?.otherLimits) for (const limit of time.otherLimits) pushArgument(args, limit);
  return { args, ...(terminalDuration || time?.ownsGovernors ? { ownsFrameRelation: true as const, tailRelationIndex: -1 } : ownsTemporalTail ? {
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
            input, offset, targetRelation, targetEnd, options, false, targetRelation === AdviceRelation.Until) : undefined;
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

const MIX_SUBSTANCE_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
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
      if (relIndex > argumentStart) {
        const typed = argumentFromParts(
          parts, argumentStart, relIndex, input, AdviceArgumentRole.Theme, options, AdviceArgumentRole.Object
        );
        pushArgument(args, quantifiedEntityArgument(
          parts, argumentStart, relIndex, input, offset,
          typed?.conceptId ? typed.role : AdviceArgumentRole.Theme, options, typed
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
        const companion = quantifiedEntityArgument(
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
    return { args: parsedArgs(argumentFromParts(
      parts, argumentStart, materialEnd, input, undefined, options, AdviceArgumentRole.Object)) };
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
  const substanceEnd = completeSuffix ? secondaryIndex : materialEnd;
  let substance = quantifiedEntityArgument(
    parts, originalSubstanceStart, substanceEnd, input, offset, AdviceArgumentRole.Substance, options);
  // A selected measured nominal already owns its quantity and needs no lookup.
  const prefix = substance?.quantity ? undefined : qualitativeAmountPrefix(
    parts, materialStart, absolutePrimary, materialEnd, input, offset, definition, options);
  const prefixNominalStart = prefix?.nominalStart;
  if (prefix) secondary = prefix.amount;
  const args: AdviceArgument[] = [];
  const split = materialRelation ? relIndex : measuredVehicle || prefixNominalStart !== undefined ? argumentStart : absolutePrimary;
  if (split > argumentStart) {
    const time = trailingTimeArgument(parts, argumentStart, split, input, options);
    const themeEnd = time?.start ?? split;
    const typed = argumentFromParts(
      parts, argumentStart, themeEnd, input, AdviceArgumentRole.Theme, options, AdviceArgumentRole.Object
    );
    pushArgument(args, quantifiedEntityArgument(
      parts, argumentStart, themeEnd, input, offset,
      typed?.conceptId ? typed.role : AdviceArgumentRole.Theme, options, typed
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
      pushArgument(args, primary);
    } else pushArgument(args, substance);
  } else pushArgument(args, substance);

  pushArgument(args, secondary);
  if (precedingLocations) for (const location of precedingLocations) pushArgument(args, location);
  const parsed = finishMixArguments(c, args, materialTailIndex, materialTailEnd, materialTailRelation, temporalTail, nominalTail);
  if (measuredVehicle) parsed.ownsAmount = true;
  return parsed;
};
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
      argument.span = rangeFor(parts, resultStart, resultEnd, c.offset);
    }
    return argument;
  };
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
    const locative = c.relIndex >= siteStart && c.relIndex < segmentEnd &&
      relationHasSemanticClass(c.relation, "locative");
    if (args.length || locative) {
      const locationStart = locative ? c.relIndex + 1 : siteStart;
      if (locationStart < segmentEnd) {
        pushArgument(args, argumentFromParts(
          parts, locationStart, segmentEnd, input, AdviceArgumentRole.Site, options
        ));
      }
      return { args };
    }
  }
  if (resultIndex < 0) {
    // A quantified Duration and an explicit medication target are separate
    // valence daughters; neither is an opaque procedural Result.
    const args = c.duration?.quantity ? [c.duration] : parsedArgs(retainResultGovernor(argumentFromParts(
      parts, resultStart, resultEnd, input, AdviceArgumentRole.Result, options
    )));
    if (definition.semanticClass === "course" && c.duration?.span) {
      const durationStart = partIndexForAbsoluteSourceStart(parts, c.duration.span.start, c.offset);
      if (durationStart !== undefined && durationStart > argumentStart)
        pushArgument(args, medicationCourseTargetFromParts(parts, argumentStart, durationStart, input, c.offset, options));
    }
    return { args };
  }
  const part = parts[resultIndex];
  return { args: parsedArgs(retainResultGovernor(
    internalArgument(key(part), part.sourceText ?? part.original, options))) };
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

/** Reuse the selected Amount for an unresolved material nominal. */
function selectedMeasuredNominal(
  c: ActionArgumentParseContext, nominal: AdviceArgument | undefined, end: number
): AdviceArgument | undefined {
  const { parts, argumentStart, input, options } = c;
  const amountEnd = c.amount?.span
    ? partIndexAfterAbsoluteSourceEnd(parts, c.amount.span.end, c.offset) : undefined;
  if (nominal && unresolvedObjectArgument(nominal) && amountEnd !== undefined && amountEnd < end &&
      c.amount?.span?.start === c.offset + parts[argumentStart]?.sourceStart) {
    // The selected head Amount and its remaining material form one measured
    // nominal. Complete configured objects and anatomical tails keep priority.
    const tailStart = instructionQuantityNominalStart(parts, amountEnd, end);
    const tail = argumentFromParts(parts, tailStart, end, input, AdviceArgumentRole.Substance, options);
    if (tail?.role === AdviceArgumentRole.Substance || tail?.role === AdviceArgumentRole.Material)
      nominal = quantifiedEntityArgument(parts, argumentStart, end, input, c.offset, nominal.role, options) ?? nominal;
  }
  return nominal;
}

const RELATED_EVENTS: ReadonlySet<EventTiming> = new Set([
  EventTiming["Before Sleep"],
  EventTiming["Before Meal"], EventTiming["Before Breakfast"], EventTiming["Before Lunch"], EventTiming["Before Dinner"],
  EventTiming["After Meal"], EventTiming["After Breakfast"], EventTiming["After Lunch"], EventTiming["After Dinner"]
]);
const LOCATIVE_RELATION_CLASS = ["locative"] as const;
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
    if (localTarget?.coding?.code || localTarget?.conceptId) pushArgument(args, localTarget);
    else {
      const nominal = selectedMeasuredNominal(c,
        argumentFromParts(parts, argumentStart, nominalEnd, input, undefined, options), nominalEnd);
      // The selected Amount owns this exact untyped nominal; complete provider
      // objects and any additional target wording keep their existing priority.
      if (!nominal || !unresolvedObjectArgument(nominal) || !doseHeadCoversPrefix(c, nominalEnd))
        pushArgument(args, nominal && unresolvedObjectArgument(nominal)
          ? selectDeterminedAdviceObject(c, nominal, argumentStart, nominalEnd) : nominal);
    }
  }
  // An explicit duration complement has its own typed bound,
  // separate from the material used for rinsing. Reuse the same source-backed duration
  // daughter as wait/infusion rather than turning "one minute" into a substance.
  const elapsed = relIndex >= 0 && relIndex < semanticEnd &&
    ACTION_DURATION_LEAD_TOKENS.has(key(parts[relIndex]))
      ? c.duration
      : undefined;
  if (elapsed) pushArgument(args, elapsed);
  else if (c.accompaniment) pushArgument(args, c.accompaniment);
  else if (c.relationTimes) for (const time of c.relationTimes) pushArgument(args, time);
  else if (relIndex >= 0 && relIndex < semanticEnd) {
    const role = relationHasGrammarFeature(relation, "activityFallback") &&
      resolveMedicationInstructionAction(key(parts[relIndex + 1]), options)
        ? AdviceArgumentRole.Activity : preferredRinseRole(relation);
    const target = argumentFromParts(parts, relIndex + 1, Math.min(c.relationTargetEnd, semanticEnd),
      input, role, options);
    if (target?.role === AdviceArgumentRole.Site && relationHasSemanticClass(relation, "locative"))
      target.relation = relation;
    // A bare measured medium also belongs to the object being cleaned.
    if (target?.role === AdviceArgumentRole.Substance && relation === AdviceRelation.With &&
        c.amount?.span && target.text === c.amount.text &&
        args.some(arg => arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Container)) {
      target.relation = relation;
      target.span = c.amount.span;
      target.quantity = c.amount.quantity;
    }
    if (target && (target.role === AdviceArgumentRole.Activity &&
        relationHasGrammarFeature(relation, "activityFallback") ||
        target.role === AdviceArgumentRole.Result && relationHasSemanticClass(relation, "temporal"))) {
      target.relation = relation;
      target.span = rangeFor(parts, relIndex + 1, Math.min(c.relationTargetEnd, semanticEnd), c.offset);
    }
    pushArgument(args, target);
  }
  else if (!selectedSite) {
    const durationStart = c.duration?.span
      ? partIndexForAbsoluteSourceStart(parts, c.duration.span.start, c.offset) : undefined;
    const directEnd = durationStart === undefined ? nominalEnd : Math.min(nominalEnd, durationStart);
    let nominal = argumentFromParts(parts, argumentStart, directEnd, input, preferredRinseRole(relation), options);
    nominal = selectedMeasuredNominal(c, nominal, directEnd);
    if (!nominal || !unresolvedObjectArgument(nominal) || !doseHeadCoversPrefix(c, directEnd))
      pushArgument(args, nominal && unresolvedObjectArgument(nominal)
        ? selectDeterminedAdviceObject(c, nominal, argumentStart, directEnd) : nominal);
  }
  // A material or time complement does not consume the selected elapsed duration.
  if (!elapsed) pushArgument(args, c.duration);
  pushArgument(args, resultTail?.argument);
  return { args };
};
const DURATION_ARGUMENT_PARSER: ActionArgumentParser = (c) => {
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
    !relationHasGrammarFeature(c.relation, "includeDuration") &&
    duration.span.start <= c.offset + c.parts[c.relIndex].sourceStart &&
    c.offset + c.parts[c.relIndex].sourceEnd <= duration.span.end;
  const tailRelationIndex = relationInDuration && durationTailStart !== undefined && durationTailStart < c.segmentEnd &&
    actionArgumentRelation(key(c.parts[durationTailStart]), c.definition.preferredRelationSemanticClasses)
      ? durationTailStart : -1;
  // A trailing condition starts outside the selected Activity; its governor
  // cannot move the Activity's start past its already bounded source.
  const activityStart = relationHasGrammarFeature(c.relation, "includeDuration") && duration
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
  if (!activity && activityStart !== undefined && activityStart === c.relIndex + 1) {
    activity = givenDoseArgument(c.parts, activityStart, c.segmentEnd, c.input, c.offset, c.relation, c.options);
    if (activity) activity = { ...activity, relation: undefined };
  }
  if (!activity && activityStart !== undefined && activityStart < c.segmentEnd) {
    if (activityStart === c.relIndex + 1 && c.relationTargetEnd < c.segmentEnd &&
        relationHasGrammarFeature(actionArgumentRelation(key(c.parts[c.relationTargetEnd])), "activityFallback")) {
      activity = knownTemporalActivity(c.parts, activityStart, c.relationTargetEnd, c.input, c.options);
      if (activity) activityEnd = c.relationTargetEnd;
    }
    activity ??= knownTemporalActivity(c.parts, activityStart, activityEnd, c.input, c.options) ??
      argumentFromParts(c.parts, activityStart, activityEnd, c.input, c.relation === AdviceRelation.Until ? AdviceArgumentRole.Result : AdviceArgumentRole.Activity, c.options);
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
    // The selected temporal governor belongs to the Activity; local Time
    // remains independently governed, including an unmarked immediacy modifier.
    if (c.relation === AdviceRelation.Until || activity.role === AdviceArgumentRole.Activity &&
        (c.relation === AdviceRelation.Before || c.relation === AdviceRelation.After)) {
      activity.relation = c.relation;
      // Only Stop licenses a bare adjacent measure as an event offset.
      // Other precautions keep their elapsed Duration and Activity separate.
      if (c.definition.semanticClass === "stop" && duration &&
          !duration.relation && durationTailStart === c.relIndex)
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
  // "Stop after two weeks": the measure says when to stop. It is not also an
  // event of that name, nor the length of the stop.
  if (c.definition.semanticClass === "stop" && c.relation === AdviceRelation.After && duration?.span &&
      activity?.span?.start === duration.span.start && activity.span.end === duration.span.end) {
    duration.relation = c.relation;
    activity = undefined;
  }
  // "Stop aspirin 7 days before surgery" names what is stopped before it says when.
  let stopped: AdviceArgument | undefined;
  if (c.definition.semanticClass === "stop" && !localTime && !c.conditionalTail) {
    const durationIndex = duration?.span ? partIndexForAbsoluteSourceStart(c.parts, duration.span.start, c.offset) : undefined;
    const end = Math.min(durationIndex ?? c.segmentEnd, c.relIndex >= c.argumentStart ? c.relIndex : c.segmentEnd);
    const verb = actionMatchAt(c.parts, c.argumentStart, c.options);
    const afterVerb = c.argumentStart + (verb?.length ?? 0);
    // "Stop taking aspirin" stops the medicine; "stop dialysis" or "stop drinking" stops that activity.
    const start = verb?.definition.semanticClass === "administration" &&
      (afterVerb < end || verb.definition.primaryAdministrationHead) ? afterVerb : c.argumentStart;
    if (start < end && end < c.segmentEnd && !(activityStart !== undefined && activityStart < end))
      stopped = argumentFromParts(c.parts, start, end, c.input, AdviceArgumentRole.Object, c.options);
    // Stop already means the medicine in hand.
    if (stopped?.conceptId === "product" && !stopped.quantity) stopped = undefined;
    if (stopped) stopped = { ...stopped, role: stopped.role === AdviceArgumentRole.Activity ? AdviceArgumentRole.Object : stopped.role, span: rangeFor(c.parts, start, end, c.offset) };
  }
  const args = parsedArgs(stopped, measuredActivity ? undefined : duration, localTime, activity);
  return relationInDuration ? { args, ownsFrameRelation: true, tailRelationIndex } : { args };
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
  temporalAdjuncts?: AdviceArgument[];
  clockAlternatives?: AdviceArgument[];
}

type MeasuredTemporalReference = TextRange & {
  timing?: TextRange;
  clockTiming?: { arguments: AdviceArgument[]; startIndex: number; endIndex: number; sourceEnd: number };
  continuation?: { span: TextRange; lemma: string };
};
type InterleavedCadence = TextRange & {
  meal?: TextRange;
  measuredReference?: MeasuredTemporalReference;
  /** Lexical evidence only. The public Time retains the whole choice. */
  clockAlternatives?: AdviceArgument[];
};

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
  authoredBoundStart?: number,
  selectedElapsed?: SelectedElapsedArguments,
  selectedCadence?: TextRange
): AdviceFrame | undefined {
  let actionIndex = segmentStart;
  const polarity = prefixed?.polarity;
  const modality = prefixed?.modality;
  if (prefixed) actionIndex = prefixed.actionIndex;
  const selectedMatch = prefixed?.match;
  // A discovered frame boundary also bounds any earlier particle lookahead.
  const actionMatch = selectedMatch && (selectedMatch.separableParticleIndex === undefined ||
      selectedMatch.separableParticleIndex < segmentEnd) ? selectedMatch
    : actionMatchAt(parts, actionIndex, options, false, prefixed ? actionIndex : undefined,
        polarity === AdvicePolarity.Negate, true, segmentEnd);
  if (!actionMatch) return undefined;
  const definition = actionMatch.definition;
  const argumentLimit = authoredBoundStart ?? segmentEnd;
  const selectedDoseSlot: { time?: DoseSlotTimeCandidate } | undefined =
    isMedicationWithholdingHeadCandidate(definition, polarity === AdvicePolarity.Negate) ? {} : undefined;
  const relIndex = relationIndex(parts, argumentStart, argumentLimit, options, false,
    definition, selectedDoseSlot);
  const rawRelation = relIndex >= 0
    ? actionRelationAt(parts, relIndex, definition.preferredRelationSemanticClasses) ??
      measuredInstrumentAt(parts, relIndex, definition, options, argumentStart)
    : undefined;
  const conditionalTail = relationHasGrammarFeature(rawRelation, "conditionalTail");
  // A conditional daughter starts a different constituent. Its later
  // temporal relations cannot become arguments of the preceding action.
  let nextRelationIndex = relIndex >= 0 && !conditionalTail
    ? relationIndex(parts, relIndex + 1, argumentLimit, options) : -1;
  // A governed action or Until result owns its internal locative nominal.
  // Continue to the next independent adjunct before bounding that constituent;
  // a relation-looking word at the result's start cannot erase the result.
  if (rawRelation === AdviceRelation.Until || relationHasGrammarFeature(rawRelation, "activityFallback") &&
      resolveMedicationInstructionAction(key(parts[relIndex + 1]), options)) {
    while (nextRelationIndex >= 0 &&
        relationHasSemanticClass(actionArgumentRelation(key(parts[nextRelationIndex])), "locative")) {
      const following = relationIndex(parts, nextRelationIndex + 1, argumentLimit, options);
      // A weekday/clock locative completes the selected Until endpoint.
      // Other governed activities keep an independently typed Time adjunct.
      if (rawRelation !== AdviceRelation.Until && timeArgumentFromParts(parts, nextRelationIndex + 1,
          following >= 0 ? following : argumentLimit, input, true, options)) break;
      nextRelationIndex = following;
    }
  }
  const nextRelation = nextRelationIndex >= 0
    ? actionRelationAt(parts, nextRelationIndex, definition.preferredRelationSemanticClasses)
    : undefined;
  const relationTargetEnd = nextRelationIndex >= 0 ? nextRelationIndex : argumentLimit;
  // A condition starts its own daughter after any number of complements.
  // Select that boundary before a quantity or temporal argument can absorb it.
  let semanticEnd = argumentLimit;
  for (let index = relIndex; index >= 0;
      index = index === relIndex ? nextRelationIndex : relationIndex(parts, index + 1, argumentLimit, options)) {
    const candidate = index === relIndex ? rawRelation : index === nextRelationIndex ? nextRelation
      : actionRelationAt(parts, index, definition.preferredRelationSemanticClasses);
    if (relationHasGrammarFeature(candidate, "conditionalTail")) {
      semanticEnd = index;
      break;
    }
  }
  const relation = conditionalTail ? undefined : rawRelation;
  const secondaryActivityTarget = nextRelationIndex >= 0
    ? resolveMedicationInstructionAction(key(parts[nextRelationIndex + 1]), options)
    : undefined;
  const secondaryActivityRelation = nextRelationIndex >= 0 &&
    secondaryActivityTarget &&
    relationHasGrammarFeature(nextRelation, "activityFallback")
      ? nextRelation
      : undefined;
  // A conditional daughter owns its own measurements and observation window.
  // They are not the preceding administration's amount or course duration.
  // Material/destination complements own their quantities independently of
  // the head Amount. Temporal adjuncts permit a later medication amount in
  // flexible word order; other valences may license postdestination amounts
  // too, e.g. Pour into a cup 5 mL.
  const directObjectValence = !definition.argumentParser || definition.argumentParser === "default";
  // Resolve the typed event daughter once, before deciding which complement
  // owns a quantity. WITH breakfast is temporal; WITH 200 mL water owns its
  // own amount. The default argument parser reuses this same daughter.
  const selectedTemporalAdjuncts = selectedElapsed?.temporalAdjuncts;
  const duration = selectedElapsed?.duration ?? parseAnyDurationArgument(parts, argumentStart, semanticEnd, input, offset);
  // The selected Duration keeps its own registered governor even when a later
  // event or an earlier material complement owns the frame-level relation.
  if (duration?.span) {
    const start = partIndexForAbsoluteSourceStart(parts, duration.span.start, offset);
    const governor = start === undefined ? undefined
      : actionArgumentRelation(key(parts[start]), definition.preferredRelationSemanticClasses);
    if (relationHasGrammarFeature(governor, "includeDuration") ||
        relationHasGrammarFeature(governor, "durationComplement")) duration.relation = governor;
  }
  const nominalAccompanimentValence = definition.argumentParser === "amount-duration" ||
    definition.argumentParser === "site-relation";
  const relationTimes = selectedTemporalAdjuncts ?? ((directObjectValence || nominalAccompanimentValence) &&
    relIndex >= 0 && !conditionalTail && relationHasGrammarFeature(relation, "timeComplement")
    ? timeArgumentsFromParts(parts, relIndex + 1, semanticEnd, input, offset, relation, relationTargetEnd, options,
        definition.argumentParser === "site-relation", relation === AdviceRelation.Until) : undefined);
  const accompaniment = nominalAccompanimentValence && !relationTimes && relIndex >= 0
    ? nominalAccompanimentArgument(parts, relIndex + 1, relationTargetEnd, input, offset, relation, options, duration)
    : undefined;
  const headOwnsAmount = accompaniment !== undefined && !doseDefiningAccompaniment(definition, accompaniment) ||
    directObjectValence && !relationTimes &&
      relationHasGrammarFeature(relation, "accompanimentComplement") ||
    (definition.argumentParser === "amount-material-destination" || definition.argumentParser === "mix-substance") &&
      !relationHasSemanticClass(relation, "temporal");
  let amountEnd = headOwnsAmount && relIndex >= argumentStart ? Math.min(relIndex, semanticEnd) : semanticEnd;
  let laterAccompaniments: AdviceArgument[] | undefined;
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
        if (nominal) (laterAccompaniments ??= []).push(nominal);
        else if (directObjectValence) {
          const companion = quantifiedEntityArgument(parts, index + 1,
            complementEnd, input, offset, AdviceArgumentRole.Substance, options);
          if (companion) {
            companion.relation = current;
            (laterAccompaniments ??= []).push(companion);
          }
        }
        if (!nominalAccompanimentValence) break;
      }
      index = following;
      current = index >= 0 ? actionArgumentRelation(key(parts[index]),
        definition.preferredRelationSemanticClasses) : undefined;
    }
  }
  // Unit meaning can depend on the full typed action context (a measured
  // topical line and its destination), while its numeric head stays local.
  let amount = definition.acceptsAmount
    ? parseQuantityArgument(parts, argumentStart, semanticEnd, input, offset, options, amountEnd)
    : undefined;
  // "Take another tablet" directs one tablet. A prohibition or permission
  // keeps the noun, which says which tablet it is about.
  if (!amount && definition.acceptsAmount && polarity !== AdvicePolarity.Negate && !prefixed?.modality) {
    const implied = impliedSingleDoseAt(parts, argumentStart, options, amountEnd);
    if (implied) amount = { role: AdviceArgumentRole.Amount,
      text: sourceFor(parts, argumentStart, implied.end, input), normalized: implied.unit,
      quantity: { value: 1, unit: implied.unit }, span: rangeFor(parts, argumentStart, implied.end, offset) };
  }

  const argumentParser = ACTION_ARGUMENT_PARSERS[definition.argumentParser ?? "default"] ??
    DEFAULT_ACTION_ARGUMENT_PARSER;
  const parsed = argumentParser({
    definition, parts, actionIndex, argumentStart,
    segmentEnd: semanticEnd,
    input, offset, options, polarity,
    relation, relIndex, relationTargetEnd, conditionalTail, relationTimes, accompaniment, amount, duration,
    interleavedCadence: selectedElapsed?.cadence ?? selectedCadence,
    firstAdministrationTime: firstAdministrationTime?.span && semanticEnd > argumentStart &&
      firstAdministrationTime.span.end <= offset + parts[semanticEnd - 1].sourceEnd ? firstAdministrationTime : undefined,
    separableParticleIndex: actionMatch.separableParticleIndex
  });
  const args = parsed.args;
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
  if (laterAccompaniments) for (const companion of laterAccompaniments) pushArgument(args, companion);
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
  const durationSpan = temporalIndex >= 0
    ? args.find(arg => arg.role === AdviceArgumentRole.Duration)?.span : undefined;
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
  const nextTimes = relationTimes && (selectedTemporalAdjuncts || relationTimes.length > 1 || selectedTimeSpan && temporalIndex >= 0 &&
      offset + parts[temporalIndex].sourceStart >= selectedTimeSpan.start &&
      offset + parts[temporalIndex].sourceStart < selectedTimeSpan.end) ? relationTimes
    : temporalIndex >= 0 && relationHasGrammarFeature(temporalRelation, "timeComplement")
      ? timeArgumentsFromParts(parts, temporalIndex + 1, temporalEnd, input, offset, temporalRelation, temporalEnd, options,
          false, definition.semanticClass === "course" || temporalRelation === AdviceRelation.Until) : undefined;
  const courseCompanion = !nextTimes && definition.semanticClass === "course" && temporalIndex >= 0
    ? nominalAccompanimentArgument(parts, temporalIndex + 1, semanticEnd,
        input, offset, temporalRelation, options, duration) ??
      argumentFromParts(parts, temporalIndex + 1, semanticEnd, input,
        temporalRelation === AdviceRelation.Until ? AdviceArgumentRole.Result
          : nextTemporal ? AdviceArgumentRole.Activity : undefined, options) : undefined;
  if (nextTimes) {
    if (selectedTemporalAdjuncts) for (const adjunct of selectedTemporalAdjuncts) pushArgument(args, adjunct);
    else {
      const bounds = semanticArgumentBounds(parts, temporalIndex + 1, temporalEnd);
      const first = parts[bounds.start], last = parts[bounds.endExclusive - 1];
      for (const time of nextTimes) pushArgument(args, { ...time,
        span: time.span ?? (first && last ? { start: offset + first.sourceStart, end: offset + last.sourceEnd } : undefined)
      });
    }
  } else if (courseCompanion?.conceptId &&
      (relationHasSemanticClass(temporalRelation, "accompaniment") ||
        courseCompanion.role === AdviceArgumentRole.MealState &&
          (relationHasSemanticClass(temporalRelation, "temporal") || relationHasSemanticClass(temporalRelation, "locative")))) {
    pushArgument(args, { ...courseCompanion, relation: temporalRelation,
      span: rangeFor(parts, temporalIndex + 1, semanticEnd, offset) });
  } else if (temporalIndex >= 0 && temporalRelation === AdviceRelation.Until) {
    const result = courseCompanion ?? argumentFromParts(parts, temporalIndex + 1, semanticEnd, input, AdviceArgumentRole.Result, options);
    if (result) {
      result.relation = temporalRelation;
      if (definition.semanticClass === "course" && duration?.quantity)
        result.span = rangeFor(parts, temporalIndex + 1, semanticEnd, offset);
      pushArgument(args, result);
    }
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
    pushArgument(args, argumentFromParts(
      parts, nextRelationIndex + 1, argumentLimit, input, AdviceArgumentRole.Activity, options
    ));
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
  // The meal itself is what a bare "skip breakfast" withholds, not a time.
  if (definition.argumentParserConfig?.medicationConditionEffect === "withhold" &&
      args[0]?.role === AdviceArgumentRole.Time && !args[0].relation &&
      BARE_MEAL_NOMINALS.has(args[0].normalized as EventTiming) && args[0].span) {
    const { start, end } = args[0].span;
    const meal = argumentFromParts(parts, parts.findIndex(part => offset + part.sourceStart === start),
      parts.findIndex(part => offset + part.sourceEnd === end) + 1, input, AdviceArgumentRole.Object, options);
    // The meal concept is named here only: its words elsewhere are event timing.
    if (meal) args[0] = { ...meal, span: args[0].span,
      conceptId: BARE_MEAL_CONCEPTS.get(args[0].normalized as EventTiming) ?? meal.conceptId };
  }
  // Likewise "skip meals" withholds the meals, not a dose taken with food.
  if ((definition.semanticClass === "withhold-administration" || definition.semanticClass === "miss") && !args[0]?.relation &&
      (args[0]?.conceptId === "food" || args[0]?.conceptId === "meal")) args[0].role = AdviceArgumentRole.Object;
  if (definition.semanticClass === "miss" && args[0]?.role === AdviceArgumentRole.Object && !args[0].conceptId) {
    const meal = BARE_MEAL_CONCEPTS.get(EVENT_TIMING_TOKENS[args[0].text.trim().toLowerCase()] as EventTiming);
    if (meal) args[0].conceptId = meal;
  }
  const coordinatedActivities = relationTimes && relationTimes.length > 1 &&
    relationTimes.every(arg => arg.role === AdviceArgumentRole.Activity && arg.relation) &&
    relationTimes.some(arg => arg.relation !== relationTimes[0].relation);
  // Each later temporal daughter retains its own governor. It cannot replace
  // the relation already selected for the head's first complement.
  const independentlyGovernedTimes = args.length > 1 && args.every(arg => arg.role === AdviceArgumentRole.Time) &&
    args.some(arg => arg.relation) && args.some(arg => !arg.relation);
  const frameRelation = coordinatedActivities || independentlyGovernedTimes ||
    parsed.ownsFrameRelation || parsed.tailRelationIndex === relIndex ? undefined
    : relation ?? secondaryActivityRelation;
  if (definition.argumentParser === "preposed-duration" &&
      !args.some((arg) => arg.role === AdviceArgumentRole.Duration)) {
    return undefined;
  }
  if (parsed.semanticEnd !== undefined) semanticEnd = parsed.semanticEnd;
  // A medication-course head owns its complete Duration and any selected
  // temporal companion. An unresolved activity cannot donate its duration
  // to that medication merely because it follows the same lexical head.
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
      if (tail.start !== temporalIndex || !(completeTimes || completeCompanion)) return undefined;
    }
  }
  // A measured medium used on a separate object belongs to that
  // cleansing procedure. A Site or a direct amount still licenses a dose.
  const cleaningMedium = amount?.span && definition.semanticClass === "cleanse" &&
    args.some(arg => (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Container) &&
      !arg.relation && !arg.quantity) &&
    args.some(arg => doseDefiningAccompaniment(definition, arg) && arg.span &&
      arg.span.start <= amount.span!.start && amount.span!.end <= arg.span.end);
  if (!parsed.ownsAmount && !cleaningMedium) pushArgument(args, amount);
  if (authoredBoundStart !== undefined && semanticEnd === authoredBoundStart) {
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

  // "After 8 hours" is when the action happens, never how long it lasts. The
  // measure keeps that governor, and its untyped copy is not a second time.
  if (definition.semanticClass === "medical_advice" && !args.some(arg => arg.role === AdviceArgumentRole.Duration)) {
    // "See your doctor in 2 weeks": this head has no duration valence of its own.
    for (let index = argumentStart; index + 1 < semanticEnd; index++) {
      const visit = actionArgumentRelation(key(parts[index])) === AdviceRelation.In
        ? durationArgumentAt(parts, index + 1, parts.length, input, offset) : undefined;
      if (!visit?.span) continue;
      const lead = offset + parts[index].sourceStart;
      for (let at = args.length - 1; at >= 0; at--)
        if (args[at].span && args[at].span!.end > lead || visit.text.indexOf(args[at].text) >= 0) args.splice(at, 1);
      args.push(visit);
      break;
    }
  }
  const waitIndex = args.findIndex(arg => arg.role === AdviceArgumentRole.Duration && arg.span && !arg.relation);
  if (waitIndex >= 0) {
    const wait = args[waitIndex];
    const start = partIndexForAbsoluteSourceStart(parts, wait.span!.start, offset);
    const end = partIndexAfterAbsoluteSourceEnd(parts, wait.span!.end, offset);
    const governor = start !== undefined && start > argumentStart - 1 && parts[start - 1]
      ? actionArgumentRelation(key(parts[start - 1])) : undefined;
    // A visit or a test is one occasion: "follow up 2 weeks" says when it is due.
    const occasion = definition.semanticClass === "follow-up" && governor !== AdviceRelation.For ||
      governor === AdviceRelation.In && (definition.semanticClass === "medical_advice" || definition.semanticClass === "communicate");
    if (start !== undefined && end !== undefined && (governor === AdviceRelation.After || occasion) &&
        (end >= semanticEnd || elapsedArgumentEndsAt(parts, end, options))) {
      args[waitIndex] = { ...wait, relation: governor === AdviceRelation.After ? governor : AdviceRelation.In };
      // "อีก 2 สัปดาห์" is "in another 2 weeks"; its modifier is not an object.
      if (occasion && SUPPLEMENTAL_DOSE_MODIFIERS.has(key(parts[start - 1]))) {
        const modifier = parts[start - 1].original.trim();
        for (let index = args.length - 1; index >= 0; index--)
          if (index !== waitIndex && args[index].text.trim() === modifier) args.splice(index, 1);
      }
      for (let index = args.length - 1; index >= 0; index--) {
        const copy = args[index];
        if (index !== waitIndex && !copy.conceptId && !copy.quantity && copy.text && wait.text.indexOf(copy.text) === 0 &&
            (copy.role === AdviceArgumentRole.Time || copy.role === AdviceArgumentRole.Activity)) args.splice(index, 1);
      }
    }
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
  // A selected quantity owns its whole terminal unit lexeme, including a
  // declared abbreviation period. Do not trim the frame inside that token.
  if (span.end < lexicalSpan.end &&
      args.some(arg => arg.quantity && arg.span?.end === lexicalSpan.end)) {
    span.end = lexicalSpan.end;
  }
  // A comma-separated continuation of a warning remains a coordinated
  // complement. The registered compound action still owns its coded meaning.
  if (polarity === AdvicePolarity.Negate && args[0]?.role === AdviceArgumentRole.Object &&
      parts[argumentStart]?.original === "," && !args[0].conceptId && !args[0].relation &&
      actionArgumentRelation(key(parts[argumentStart + 1])) === undefined &&
      coordinationConnectorKind(key(parts[argumentStart + 1])) === "unknown" &&
      args[0].text && registeredNominalLabel("or " + args[0].text, "en")) {
    const object = args[0];
    args[0] = { ...object, text: "or " + object.text };
  }
  if (definition.code === "chew" && args[0]?.conceptId === "gum" && !frameRelation &&
      !args[0].relation && key(parts[argumentStart]) === "gum")
    args[0] = { role: AdviceArgumentRole.Object, text: args[0].text, i18n: { en: "gum", th: "หมากฝรั่ง" } };
  // Optional procedural actions retain their lexical warning force. A
  // licensed affirmative administration takes the action's own force instead.
  const prefixForce = prefixed?.force === AdviceForce.Warning &&
    polarity !== AdvicePolarity.Negate && definitionCanRepresentPrimaryAdministration(definition)
    ? undefined : prefixed?.force;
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
      i18n: definition.i18n ? { ...definition.i18n } : undefined,
      realizer: definition.realizer,
      realizerConfig: cloneMedicationInstructionActionRealizerConfig(definition.realizerConfig),
      codings,
      semanticComponents: medicationInstructionActionSemanticComponentsForArgs(definition, args,
        definition.aliasSemanticComponents ? sourceFor(parts, actionIndex, argumentStart, input) : undefined)
    },
    relation: frameRelation,
    args,
    span,
    sourceText: input.slice(span.start - offset, span.end - offset),
    sequenceIndex
  };
  // "Otherwise hold", with nothing held, is the alternative to taking the dose.
  if (medicationInstructionActionTypedWithholdingTarget(definition, args) === true ||
      definition.code === "hold" && !args.length &&
        /\b(?:otherwise|else)\s*[,;:]?\s*$/iu.test(input.slice(0, span.start - offset)))
    refineMedicationInstructionWithholdingSense(frame, definition);
  if (prefixed?.preposedTheme) {
    const bounds = prefixed.preposedTheme;
    const theme = argumentFromParts(parts, bounds.start, bounds.end, input, undefined, options);
    if (theme) return composePreposedContactTheme(frame, {
      ...theme, span: rangeFor(parts, bounds.start, bounds.end, offset)
    });
  }
  return frame;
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
  for (let i = 0; i < prefix.parts.length; i++)
    if (key(parts[index + i]) !== prefix.parts[i]) return false;
  return true;
}

type ActionDirectiveSelection = Omit<PrefixedActionMatch, "match"> & { match?: ActionMatch };

const ACTION_MODAL_DIRECTIVE_LEADS = new Set(
  ACTION_DIRECTIVE_PREFIXES.filter(prefix => prefix.modality).map(prefix => prefix.parts[0])
);

/** A nominal governor does not turn an objectless relational complement
 * into a separate imperative merely because its noun also names an action. */
function actionCandidateIsNominalComplement(
  parts: Lexeme[],
  index: number,
  governor: ActionDefinition | undefined,
  options?: ParseOptions,
  argumentStart = index
): boolean {
  const previous = parts[index - 1];
  // A determiner at the direct object's start selects its nominal even when
  // that noun is also a registered action (for example, "swallow the rinse").
  const determined = Boolean(governor && index === argumentStart + 1 && INSTRUCTION_NOMINAL_ARTICLES.has(key(previous)));
  if (!determined && (governor?.semanticClass !== "avoidance" || governor.argumentParser !== "object-duration")) return false;
  // A later nominal head can follow a modifier or a preceding noun. An
  // explicit coordinator still introduces its own possible directive.
  if (index > argumentStart && (previous?.kind !== "WORD" ||
      ACTION_COORDINATION_CONNECTORS.has(key(previous)) || ACTION_SEQUENCE_MARKERS.has(key(previous)))) return false;
  const candidate = actionMatchAt(parts, index, options);
  if (!candidate || !determined && candidate.definition.argumentParser !== "object-duration") return false;
  const next = parts[index + candidate.length];
  // This candidate has no direct object of its own. Its registered argument
  // relation can qualify the complete nominal just as a terminal boundary can;
  // it does not supply a recipient for an independent command.
  return !next || isPunctuation(key(next)) ||
    ACTION_COORDINATION_CONNECTORS.has(key(next)) || ACTION_SEQUENCE_MARKERS.has(key(next)) ||
    Boolean(actionArgumentRelation(key(next)));
}

/** A measured After complement can cross a registered unit period. A
 * separate imperative after that period must still start its own clause. */
function hasRepeatDelay(parts: Lexeme[], after: number, options?: ParseOptions): boolean {
  if (resolveActionRelationSurface(key(parts[after])) !== AdviceRelation.After) return false;
  const delay = clinicalDurationAt({ tokens: parts, options }, after + 1, true);
  if (!delay) return false;
  if (elapsedArgumentEndsAt(parts, delay.end, options)) return true;
  if (!MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[delay.end]))) return false;
  const context = { tokens: parts, options };
  return maximumOccurrenceAt(context, delay.end)?.headStart === delay.end ||
    maximumDosePerPeriodAt(context, delay.end)?.headStart === delay.end;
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
  const prefixes = directivesStartingWith(key(parts[prefixStart]),
    coordinated || ACTION_COORDINATION_CONNECTORS.has(key(parts[index - 1])));
  for (let i = 0; i < prefixes.length; i++) {
    const prefix = prefixes[i];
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
    if (prefix.complement === "activity" && prefix.polarity === AdvicePolarity.Negate &&
        directivePrefixIsLicensed(parts, prefixStart, prefix) &&
        resolveMedicationInstructionConcept(key(parts[complementStart]), options)?.role === AdviceArgumentRole.Substance) {
      const next = key(parts[complementStart + 1]);
      // A food noun can also license a meal event. Bind its complete
      // nominal here, just as for a measured or coordinated restriction.
      // Leave ordinary self-contained warnings to their registered codes.
      const event = EVENT_TIMING_TOKENS[key(parts[complementStart])];
      const boundary = !next || isPunctuation(next) || ACTION_SEQUENCE_MARKERS.has(next);
      if ((event && boundary) || next === "," || ACTION_COORDINATION_CONNECTORS.has(next) || actionArgumentRelation(next)) {
        const definition = getMedicationInstructionAction("avoid", options);
        if (definition)
          return { actionIndex: prefixStart, match: { definition, length: prefix.parts.length }, explicitDirective: true };
      } else if (event && retainUnknown && !boundary) {
        return { actionIndex: complementStart, explicitDirective: true, polarity: prefix.polarity };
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
      explicitDirective: true,
      polarity: prefix.polarity,
      modality: prefix.modality,
      force: prefix.force,
      ...(preposedModifier ? { preposedModifier } : {}),
      ...(prefix.requiresCoordination ? { requiresCoordination: true } : {}),
      ...(prefix.complement === "contact-clause"
        ? { preposedTheme: { start: complementStart, end: actionIndex } } : {})
    };
  }
  // A complete registered modifier immediately before a procedure belongs
  // to that action, including across coordination. Retain the selected typed
  // daughter so its meaning and source survive the same frame/wire owners.
  const modifier = preposedActionModifierAt(parts, index, options);
  // A following directive head keeps its own polarity and complement. It
  // cannot absorb a preceding action's postposed Manner as a bare procedure.
  if (modifier && !NEGATIVE_ACTION_DIRECTIVE_LEADS.has(key(parts[index + 1]))) {
    const match = actionMatchAt(parts, index + 1, options);
    // An adjacent medication dose owns Immediate when the following bare
    // repeat supplies its own delay. Explicit directive prefixes stay above.
    if (modifier.code === "immediacy" && match?.definition.procedural &&
        match.definition.semanticClass === "repeat" && match.definition.acceptsAmount &&
        index >= 2 && (dottedDoseUnitAt(parts, index - 2) ||
          medicationAmountAt({ tokens: parts, options, limit: index }, index - 2)?.end === index)) {
      const start = index + 1 + match.length;
      const amount = medicationAmountAt({ tokens: parts, options }, start);
      const end = amount?.unit ? amount.end : start;
      if (hasRepeatDelay(parts, dottedDoseUnitAt(parts, end - 1) ? end + 1 : end, options)) return unresolved;
    }
    if (match?.definition.procedural && !actionMatchAt(parts, index, options)) return {
      actionIndex: index + 1, match,
      preposedModifier: { index, argument: argumentFromConceptDefinition(modifier,
        parts[index].sourceText ?? parts[index].original) }
    };
  }
  return unresolved;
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
  return prefixed !== undefined && actionDirectiveLicenseAt(
    parts, prefixed.preposedModifier?.index ?? prefixed.actionIndex) === true;
}

/** Preserve the lexical daughter while the conditional owner selects whether
 * its modal predicate belongs to an antecedent or an independent directive. */
export function actionFrameHasEmbeddedModal(
  parts: Lexeme[], frame: AdviceFrame, options?: ParseOptions
): boolean {
  if (frame.modality === undefined) return false;
  const start = parts.findIndex(part => part.sourceStart === frame.span.start);
  const prefixed = start < 0 ? undefined : prefixedActionAt(parts, start, options);
  return prefixed !== undefined && actionDirectiveLicenseAt(
    parts, prefixed.preposedModifier?.index ?? prefixed.actionIndex) === false;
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

function actionCandidateBelongsToCurrentFrame(
  parts: Lexeme[],
  index: number,
  argumentStart: number,
  current: ActionDefinition | undefined,
  input: string,
  options?: ParseOptions
): boolean {
  const candidateSurface = key(parts[index]);
  const candidateDefinition = resolveMedicationInstructionAction(candidateSurface, options);
  const candidateCode = candidateDefinition?.code ?? candidateSurface;
  const previous = key(parts[index - 1]);
  const previousKind = parts[index - 1]?.kind;
  const next = key(parts[index + 1]);

  // A relation keeps its complete typed nominal complement even when a word
  // inside it can also head a command (e.g. "each use" or measured material).
  const directiveLicense = actionDirectiveLicenseAt(parts, index);
  let contiguousNominal = !directiveLicense;
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const token = key(parts[cursor]);
    if (/^[,;:.]$/u.test(token) || ACTION_SEQUENCE_MARKERS.has(token)) break;
    const relation = resolveActionRelationSurface(token);
    // An unrecognized locative head keeps a contiguous source compound.
    // Its internal action spelling cannot prove a new imperative. A resolved
    // head, separate source word, connector or explicit directive can.
    if (contiguousNominal && cursor + 1 < index && relationHasSemanticClass(relation, "locative")) {
      const nominal = argumentFromParts(parts, cursor + 1, index, input, undefined, options);
      if (nominal && unresolvedObjectArgument(nominal)) return true;
    }
    contiguousNominal = contiguousNominal && !relation &&
      coordinationConnectorKind(token) === "unknown" &&
      parts[cursor].sourceEnd === parts[cursor + 1].sourceStart;
    // An Until complement can contain a modal activity without introducing a
    // second directive. Conditional scopes still receive their action daughter
    // from the ordinary lexical matcher before the HPSG owner attaches it.
    if (relation === AdviceRelation.Until && directiveLicense === false) return true;
    if (relationHasSemanticClass(relation, "accompaniment") || relationHasSemanticClass(relation, "locative")) {
      const quantity = parseQuantityArgument(parts, cursor + 1, index, input, 0, options);
      if (quantity?.span && quantity.span.start === parts[cursor + 1].sourceStart) {
        const quantityEnd = partIndexAfterAbsoluteSourceEnd(parts, quantity.span.end, 0);
        if (quantityEnd !== undefined && quantityEnd <= index &&
            instructionQuantityNominalStart(parts, quantityEnd, index) === index) return true;
      }
      const prefix = current && qualitativeAmountPrefix(parts, cursor + 1, index, index,
        input, 0, current, options);
      if (prefix?.nominalStart === index) return true;
    }
    if (!relationHasGrammarFeature(relation, "timeComplement")) continue;
    // A registered object can complete the wait's governed activity even
    // when its final word is also a medication action.
    if (current?.argumentParser === "duration-activity" && !directiveLicense) {
      const limit = medicationInstructionConceptSpanLimit(candidateSurface, options, "end");
      const first = Math.max(cursor + 2, index + 1 - limit);
      for (let start = first; start < index; start++) {
        const object = resolveMedicationInstructionConcept(canonicalTokenRange(parts, start, index + 1), options);
        if (object?.role === AdviceArgumentRole.Object) return true;
      }
    }
    const complement = parts.slice(cursor + 1, index + 1).map(key).join(" ");
    const complementRole = resolveMedicationInstructionConcept(complement, options)?.role;
    // "Peritoneal dialysis" is one activity; its last word does not begin an action.
    if (complementRole === AdviceArgumentRole.Time ||
        complementRole === AdviceArgumentRole.Activity && cursor + 1 < index && !directiveLicense) {
      return true;
    }
    break;
  }

  if (!current) return false;
  // A safety head's declared Activity complement owns an adjacent registered
  // activity form. It is not a new positive medication action whose condition
  // could license dose-local PRN timing.
  if (current.safetyScopeTarget && current.argumentParser === "duration-activity" &&
      index === argumentStart && !directiveLicense &&
      actionActivityForm(parts, index, index + 1, candidateDefinition, options)) return true;
  // The selected action can take a declared Amount directly before its material.
  const initialAmount = qualitativeAmountPrefix(parts, argumentStart, index, index,
    input, 0, current, options);
  if (initialAmount?.nominalStart === index) return true;

  // A selected activity keeps its amount. After coordination, registered
  // verbal aliases can still introduce an independent action; an ambiguous
  // substance/action word needs a typed amount rather than a duration.
  const nominal = resolveMedicationInstructionConcept(candidateSurface, options);
  const value = parts[index + 1];
  const startsAmount = Boolean(
    value && (value.kind === "NUMBER" || value.kind === "NUMBER_RANGE" ||
      INSTRUCTION_NUMBER_WORDS.has(key(value))) &&
    instructionQuantityUnitAt(parts, index + 2, parts.length, options) &&
    !durationArgumentAt(parts, index + 1, parts.length, input, 0)
  );
  // A course selects the complete Activity daughter. Its existing target
  // validator decides whether that activity continues this medication.
  if (current.semanticClass === "course" && index === argumentStart &&
      nominal?.role === AdviceArgumentRole.Activity && !startsAmount) return true;
  if (
    current.semanticClass === "avoidance" &&
    (index === argumentStart || ACTION_COORDINATION_CONNECTORS.has(previous) || previous === ",") &&
    (nominal?.role === AdviceArgumentRole.Activity &&
      (index === argumentStart || (nominal.verbalAliases?.indexOf(candidateSurface) ?? -1) < 0) ||
      nominal?.role === AdviceArgumentRole.Substance && !startsAmount)
  ) return true;
  // A temporal/prepositional predicate can select a coordinated LIST of
  // substances. An ambiguous noun/verb such as "drink" is not a fresh
  // imperative after "wait ... before food, drink, or other medicines".
  // Reuse typed nominal roles and the existing relation vocabulary;
  // a fresh "drink 10 mL" remains an independent action.
  if (nominal?.role === AdviceArgumentRole.Substance && !startsAmount &&
      (ACTION_COORDINATION_CONNECTORS.has(previous) || /^[,]$/u.test(previous))) {
    let previousNominal: AdviceArgumentRole | undefined;
    let relationOwnsComplement = current.semanticClass === "avoidance";
    for (let cursor = index - 2; cursor >= Math.max(0, index - 7); cursor -= 1) {
      const before = key(parts[cursor]);
      if (/^[;.!?]$/u.test(before)) break;
      const relation = resolveActionRelationSurface(before);
      // A preparation's selected medium is complete before a coordinated
      // administration head. Temporal/avoidance nominals still own their list.
      const preparationMedium = current.semanticClass === "prepare" &&
        (relationHasSemanticClass(relation, "locative") ||
          relationHasSemanticClass(relation, "accompaniment"));
      if (relation && !preparationMedium && (
        relationHasGrammarFeature(relation, "timeComplement") ||
        relationHasGrammarFeature(relation, "activityFallback") ||
        relationHasGrammarFeature(relation, "accompanimentComplement")
      )) relationOwnsComplement = true;
      if (!previousNominal) {
        const priorConcept = resolveMedicationInstructionConcept(before, options);
        if (priorConcept?.role === AdviceArgumentRole.Substance) {
          previousNominal = priorConcept.role;
        }
      }
    }
    // A candidate selecting its own registered object is an action, not the
    // bare noun member licensed above (e.g. a drink versus drink alcohol).
    const followingObject = candidateDefinition?.acceptsAmount
      ? resolveMedicationInstructionConcept(next, options) : undefined;
    const hasObject = followingObject && [
      AdviceArgumentRole.Object, AdviceArgumentRole.Substance, AdviceArgumentRole.Material,
      AdviceArgumentRole.Theme, AdviceArgumentRole.Site, AdviceArgumentRole.Container
    ].indexOf(followingObject.role) >= 0;
    if (relationOwnsComplement && previousNominal === nominal.role && !hasObject) return true;
  }

  for (const license of current.continuationLicenses ?? []) {
    if (license.candidateAction !== candidateCode) continue;
    const previousLicensed = !license.previousConcepts?.length && !license.previousKinds?.length ||
      (license.previousConcepts?.indexOf(previous) ?? -1) !== -1 ||
      (license.previousKinds?.indexOf(previousKind as "NUMBER" | "NUMBER_RANGE") ?? -1) !== -1;
    const nextLicensed = !license.nextConcepts?.length || license.nextConcepts.indexOf(next) !== -1;
    if (previousLicensed && nextLicensed) return true;
  }

  const relationLicenses = candidateDefinition?.continuationAfterRelations;
  if (relationLicenses?.length) {
    for (let cursor = Math.max(0, index - 3); cursor < index; cursor += 1) {
      if (relationLicenses.indexOf(key(parts[cursor])) !== -1) return true;
    }
  }
  return false;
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
    if (/^[;.!?]$/u.test(parts[index].original)) {
      cursor = index + 1;
      break;
    }
  }
  if (cursor >= actionStart) return undefined;
  const relation = resolveActionRelationSurfaceByGrammarFeature(
    key(parts[cursor]),
    "preposedAction"
  );
  if (relation && cursor + 1 < actionStart)
    return { relation, relationIndex: cursor, targetStart: cursor + 1, targetEnd: actionStart };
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

function attachPreposedActionRelation(
  frame: AdviceFrame,
  attachment: PreposedActionRelation,
  parts: Lexeme[],
  sourceText: string,
  baseOffset: number,
  options?: ParseOptions
): void {
  if (frame.relation !== undefined && !attachment.calendar) return;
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
  else pushArgument(frame.args, argumentFromParts(parts, attachment.targetStart,
    attachment.targetEnd, sourceText, fallbackRole, options));
  const first = parts[attachment.relationIndex];
  if (!first) return;
  frame.span.start = baseOffset + first.sourceStart;
  frame.sourceText = sourceText.slice(first.sourceStart, frame.span.end - baseOffset);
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

function actionTailStartsPhrase(parts: Lexeme[], index: number, phrases: ReadonlySet<string>): boolean {
  for (const words of actionTailPhraseTokens(phrases)) {
    if (!words.length || index + words.length > parts.length) continue;
    if (words.every((word, offset) => key(parts[index + offset]) === word)) return true;
  }
  return false;
}

function actionHasLocalRelationBefore(parts: Lexeme[], actionStart: number, index: number): boolean {
  for (let cursor = actionStart + 1; cursor < index; cursor += 1) {
    if (Boolean(actionArgumentRelation(key(parts[cursor])))) return true;
  }
  return false;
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
    const resolved = resolveBodySitePhrase(siteText, options?.siteCodeMap, {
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

const BARE_MEAL_CONCEPTS: ReadonlyMap<EventTiming, string> = new Map([
  [EventTiming.Breakfast, "breakfast-meal"], [EventTiming.Lunch, "lunch-meal"], [EventTiming.Dinner, "dinner-meal"]
]);

const BARE_MEAL_NOMINALS: ReadonlySet<EventTiming | undefined> = new Set([
  EventTiming.Breakfast, EventTiming.Lunch, EventTiming.Dinner, EventTiming.Meal
]);

/** "before each meal": the determiner belongs to the governed event. */
function distributiveEventAt(parts: readonly Lexeme[], index: number): boolean {
  return EVENT_DISTRIBUTIVE_DETERMINERS.has(key(parts[index])) && index > 0 &&
    MEAL_RELATION_BY_TOKEN.has(key(parts[index - 1])) && eventTimingExpressionAt(parts, index) !== undefined;
}

/** "skip lunch if …" ends at the meal; "breakfast and dinner doses" does not. */
function bareMealEndsClause(parts: Lexeme[], index: number): boolean {
  let end = index;
  while (BARE_MEAL_NOMINALS.has(EVENT_TIMING_TOKENS[key(parts[end])])) end++;
  const next = key(parts[end]);
  return !next || isPunctuation(next) || next === "if" || next === "when" || next === "unless";
}

/** "1 tablet for pain" names why the dose is taken. The symptom is not
 * something the patient takes, so it cannot become the action's object. */
function administrationReasonAt(parts: Lexeme[], index: number, options?: ParseOptions): boolean {
  let reasonStart = key(parts[index]) === AdviceRelation.For ? index + 1 : undefined;
  for (const lead of PRN_CONTEXTUAL_REASON_LEADS)
    if (lead.requiresKnownReason && lead.parts.every((part, offset) =>
      parts[index + offset]?.original.trim().toLowerCase() === part)) {
      reasonStart = index + lead.parts.length;
      break;
    }
  if (reasonStart === undefined) return false;
  let reason = "";
  for (let end = reasonStart; end < parts.length && end < reasonStart + 5; end++) {
    reason += (reason ? " " : "") + parts[end].original;
    if (resolveSymptomDefinition(reason, options?.prnReasonMap)) return true;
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
  if (!token || distributiveEventAt(parts, index)) return false;
  if (definition?.semanticClass === "retain" && index > argumentStart && key(parts[index - 1]) === "your") return false;
  // A registered course opening belongs to the regimen, outside any
  // preceding event complement of the administration or adjustment.
  if (index > argumentStart && NEXT_DAY_START_LEADS.has(token) && !negatedAction && !governedComplement &&
      definitionCanRepresentPrimaryAdministration(definition) &&
      courseStartNominalAt({ tokens: parts, options }, index) &&
      explicitDoseLexicalEnd(parts, argumentStart, options, index) !== undefined) return true;
  // A withholding verb can select an elliptical temporal DOSE nominal. That
  // argument is not an additional global administration timing modifier.
  // A complete registered nominal may place its dose head after coordinated
  // events. A later event outside that selected prefix remains independent.
  if (definition?.argumentParserConfig?.medicationConditionEffect &&
      (DOSE_TARGET_EVENT_MEMBERS.has(EVENT_TIMING_TOKENS[token]) ||
       DOSE_TARGET_MERIDIEM_CLOCK_RANGES.has(token) ||
       (EVENT_TIMING_TOKENS[token] &&
        (medicationDoseSlotNominalEnd(parts.slice(argumentStart).map(key), options) ?? 0) > index - argumentStart))) return false;
  // A meal named directly by a withholding head is its object ("skip
  // breakfast"). Dosing "with breakfast" needs its own governor.
  if (definition?.argumentParserConfig?.medicationConditionEffect === "withhold" &&
      BARE_MEAL_NOMINALS.has(EVENT_TIMING_TOKENS[token]) &&
      parts.slice(argumentStart, index).every(part => INSTRUCTION_NOMINAL_ARTICLES.has(key(part)) ||
        BARE_MEAL_NOMINALS.has(EVENT_TIMING_TOKENS[key(part)])) &&
      (bareMealEndsClause(parts, index) || !medicationDoseSlotNominalEnd(parts.slice(argumentStart).map(key), options))) return false;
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
  if (negatedAction && index === argumentStart && isExplicitPrnClauseLead(parts, index)) return false;
  if (PRN_LEADS.has(token) || governedComplement && isExplicitPrnClauseLead(parts, index) ||
      regimenTail && PRN_STANDALONE_REASON_LEADS.has(token) ||
      !regimenTail && !negatedAction && definitionCanRepresentPrimaryAdministration(definition) &&
        administrationReasonAt(parts, index, options) ||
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
  if (!negatedAction && (ROUTE_GOVERNORS.has(token) || index > argumentStart &&
      definition?.acceptsAmount && !localAmountUnit && !hasRouteMeaning(parts[index]))) {
    const route = actionRouteEnd(parts, index, options);
    if (route && route > index + 1 && (ROUTE_GOVERNORS.has(token) ||
        explicitDoseLexicalEnd(parts, argumentStart, options, index) === index)) return true;
  }
  // A counted presentation keeps its unit even when that word also names a route.
  if (!negatedAction && !localAmountUnit && !actionArgumentRelation(token) &&
      (options?.routeMap?.[token] || hasRouteMeaning({ lower: token }))) {
    // The determiner starts the same governed nominal. Its first modifier
    // can also be a route (e.g. "with an oral syringe").
    const governor = index > argumentStart + 1 && next && INSTRUCTION_NOMINAL_ARTICLES.has(key(previous))
      ? index - 2 : index - 1;
    const previousRelation = actionArgumentRelation(key(parts[governor])) ??
      measuredInstrumentAt(parts, governor, definition, options, argumentStart);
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
  // The elapsed measurement belongs to the repeat. Once its medication
  // delay and optional medication amount are complete, an independent
  // count or dose-per-period ceiling belongs to the regimen.
  if (definition?.semanticClass === "repeat" && definition.acceptsAmount && !negatedAction &&
      MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(token) &&
      (maximumOccurrenceAt({ tokens: parts, options }, index)?.headStart === index ||
        maximumDosePerPeriodAt({ tokens: parts, options }, index)?.headStart === index)) {
    const end = key(parts[index - 1]) === "," ? index - 1 : index;
    const context = { tokens: parts, options, limit: end };
    const amount = medicationAmountAt(context, argumentStart);
    const amountEnd = amount?.unit ? amount.end : argumentStart;
    const after = dottedDoseUnitAt(parts, amountEnd - 1) ? amountEnd + 1 : amountEnd;
    if (after + 1 < end && resolveActionRelationSurface(key(parts[after])) === AdviceRelation.After) {
      const delay = clinicalDurationAt(context, after + 1, true);
      if (delay?.end === end) return true;
      if (delay && !amount?.unit && delay.end < end) {
        const trailing = medicationAmountAt(context, delay.end);
        if (trailing?.unit && trailing.end === end) return true;
      }
    }
  }
  // A complete selected Time can end before an independent occurrence cap,
  // including without a separator. The declared nominal owner supplies proof;
  // an unknown object or a procedural count cannot supply that Time.
  if (!negatedAction && definitionCanRepresentPrimaryAdministration(definition) &&
      MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(token) &&
      maximumOccurrenceAt({ tokens: parts, options }, index) &&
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
  if (!actionHasLocalRelationBefore(parts, actionStart, index)) return true;
  // "Between meals", "between cheek and gum" name when or where. How often
  // the medicine is taken stays with the medicine.
  if (!negatedAction && (definitionCanRepresentPrimaryAdministration(definition) || definition?.definesDose) && !EVENT_TIMING_TOKENS[token] &&
      !ACTION_COORDINATION_CONNECTORS.has(key(previous)) && !INSTRUCTION_NOMINAL_ARTICLES.has(key(previous)))
    for (let cursor = index - 2; cursor > actionStart; cursor--) {
      const relation = actionArgumentRelation(key(parts[cursor]));
      if (relationHasSemanticClass(relation, "interval")) return true;
      if (relation) break;
    }
  // A completed typed WITH-material constituent cannot consume a following
  // regimen cadence. This is the same argument unifier used to build the
  // action; a mere preceding preposition without a typed complement does
  // not license this boundary.
  for (let cursor = index - 1; cursor > actionStart; cursor -= 1) {
    const relation = actionArgumentRelation(key(parts[cursor]));
    // "hs", "ac" and "pc" state their own before or after. They cannot name
    // what accompanies the action, so the material before them is complete.
    if (!negatedAction && cursor + 1 < index && RELATED_EVENTS.has(EVENT_TIMING_TOKENS[token]) &&
        relationHasGrammarFeature(relation, "accompanimentComplement") &&
        !INSTRUCTION_NOMINAL_ARTICLES.has(key(previous))) return true;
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
    // "with 15 mL warm water BID": the authored material also ends before a
    // complete cadence, whether or not its own words are registered.
    if (!negatedAction && (timingAbbreviationAt(parts[index], token) ||
        cadenceNominalEnd({ tokens: parts, options }, index) !== undefined)) return true;
    const complement = definition?.argumentParser === "site-relation"
      ? nominalAccompanimentArgument(parts, cursor + 1, index, input, 0, relation, options)
      : argumentFromParts(parts, cursor + 1, index, input, undefined, options);
    if (complement?.role === AdviceArgumentRole.Substance && complement.conceptId ||
        definition?.argumentParser === "site-relation" && complement?.quantity &&
        (complement.role === AdviceArgumentRole.Substance || complement.role === AdviceArgumentRole.Material)) {
      return true;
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
      Boolean(ACTION_SEQUENCE_MARKERS.has(key(parts[index + 1])) || actionMatchAt(parts, index + 1, options) ||
        prefixedActionAt(parts, index + 1, options));
}

/** Clock offsets use the same measured duration vocabulary as procedures,
 * without a separate course or duration governor. */
function clockMeasureAt(parts: Lexeme[], start: number, input: string, offset: number, wordingOnly = false) {
  if (!parts[start] || ACTION_DURATION_LEAD_TOKENS.has(key(parts[start]))) return undefined;
  const lead = shortProcedureDurationAt(parts, start, input, offset);
  // Clock limits need a common elapsed unit for both endpoints. Keep
  // authored text and normalize only the quantity used for comparison.
  if (!wordingOnly && lead && !lead.duration.quantity && !lead.duration.relation) {
    const range = clinicalDurationAt({ tokens: parts, limit: lead.end }, start, true, shortProcedureDurationUnit)?.range;
    if (range?.low?.unit && range.high?.unit && range.low.value !== undefined && range.high.value !== undefined) {
      const unit = range.low.unit;
      const high = elapsedDurationInUnit(range.high.value, range.high.unit, unit);
      if (high !== undefined && high >= range.low.value)
        lead.duration.quantity = { unit, range: { low: range.low.value, high } };
    }
  }
  return lead && (lead.duration.quantity || wordingOnly) && !lead.duration.relation ? lead : undefined;
}

function measuredAdministrationAt(parts: Lexeme[], index: number, options?: ParseOptions): boolean {
  const action = actionMatchAt(parts, index, options);
  return !!action?.definition.acceptsAmount && definitionCanRepresentPrimaryAdministration(action.definition) &&
    explicitDoseLexicalEnd(parts, index + action.length, options) !== undefined;
}

/** Bounded clock limits keep their own governors on the elapsed action. */
function elapsedClockAt(
  parts: Lexeme[], relationIndex: number, relation: AdviceRelation | undefined, input: string, offset: number,
  options?: ParseOptions, adjacent?: number
): { temporalAdjuncts: AdviceArgument[]; clockAlternatives?: AdviceArgument[]; end: number } | undefined {
  // A second bare measure directly governs the following clock list.
  const lead = relation === undefined ? clockMeasureAt(parts, relationIndex, input, offset) : undefined;
  if (lead) {
    relationIndex = lead.end;
    relation = actionArgumentRelation(key(parts[relationIndex]));
  }
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return undefined;
  const clocks = referenceClocksAt(parts, relationIndex, input, offset, options, true, undefined, lead?.duration.quantity);
  if (!clocks) return undefined;
  if (clocks.end !== adjacent && !elapsedArgumentEndsAt(parts, clocks.end, options) &&
      cadenceNominalEnd({ tokens: parts, options }, clocks.end) === undefined) {
    // A complete following dose can start directly after the clock suffix.
    // Leave its predicate and amount outside the preceding time window.
    if (!measuredAdministrationAt(parts, clocks.end, options)) return undefined;
  }
  if (lead) {
    const time = clocks.args[0];
    if (!lead.duration.span || !time.span) return undefined;
    // The public argument owns the whole measure. Keep the lexical clock
    // daughters at their original positions for the procedure's timing rules.
    if (!clocks.clockAlternatives) clocks.clockAlternatives = clocks.args.map(arg => ({ ...arg }));
    const start = lead.duration.span.start;
    time.span = { start, end: time.span.end };
    time.text = input.slice(start - offset, time.span.end - offset);
  }
  return { temporalAdjuncts: clocks.args, clockAlternatives: clocks.clockAlternatives, end: clocks.end };
}

/** An administration can own an adjoining clock limit independently of
 * cadence. The action keeps the governors, the chart covers the same clocks
 * as procedural daughters so their numerals cannot introduce a dose. */
function selectRelativeClock(
  frame: AdviceFrame, previous: AdviceFrame | undefined, parts: Lexeme[], input: string, offset: number, options?: ParseOptions
): (TextRange & { times: string[] }) | undefined {
  const first = frame.args.findIndex(arg => arg.role === AdviceArgumentRole.Time &&
    (arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After));
  const time = frame.args[first];
  let start = 0;
  let adjacent: number | undefined;
  if (time?.span) {
    const position = partIndexForAbsoluteSourceStart(parts, time.span.start, offset);
    if (!position || actionArgumentRelation(key(parts[position - 1])) !== time.relation) return undefined;
    start = position - 1;
    if (frame.span.start === offset + parts[start].sourceStart)
      adjacent = partIndexAfterAbsoluteSourceEnd(parts, time.span.end, offset, position);
    // An already selected procedure Duration stays with the procedure.
    // Only a separate, bare measure may modify the clock.
    if (start >= 2 && parts[start - 2].kind === LexKind.Number &&
        !frame.args.some(arg => arg.role === AdviceArgumentRole.Duration &&
          arg.span?.end === offset + parts[start - 1].sourceEnd)) {
      const lead = shortProcedureDurationAt(parts, start - 2, input, offset);
      if (lead?.end === start && !lead.duration.relation) start -= 2;
    }
  } else if (frame.span.start > offset + parts[0].sourceStart) {
    adjacent = partIndexForAbsoluteSourceStart(parts, frame.span.start, offset);
    // A completed contact instruction may precede a fronted time on
    // the measured administration, including one with an exact clock.
    if (previous?.predicate.semanticClass === "communicate" && adjacent !== undefined) {
      const end = partIndexAfterAbsoluteSourceEnd(parts, previous.span.end, offset, 0);
      if (end !== undefined && end + 1 < adjacent && parts[end].original === ",") start = end + 1;
    }
  }
  const read = () => elapsedClockAt(parts, start, actionArgumentRelation(key(parts[start])), input, offset, options, adjacent);
  let limit = time?.span || adjacent !== undefined ? read() : undefined;
  if (!time?.span && adjacent !== undefined && limit && limit.end !== adjacent &&
      !(limit.end + 1 === adjacent && parts[limit.end].original === ",")) limit = undefined;
  // A later action can introduce its own cadence and clock limits just
  // like the first one. A nonadjacent earlier clock cannot own this action.
  if (!time?.span && !limit) {
    let end = partIndexAfterAbsoluteSourceEnd(parts, frame.span.end, offset, 0);
    if (end === undefined || end >= parts.length) return undefined;
    if (dottedDoseUnitAt(parts, end - 1)) end++;
    const route = actionRouteEnd(parts, end, options);
    const cadence = cadenceNominalEnd({ tokens: parts, options }, route ?? end);
    const after = cadence ?? route;
    if (after === undefined || after >= parts.length) return undefined;
    start = parts[after].original === "," ? after + 1 : after;
    if (start >= parts.length) return undefined;
    adjacent = undefined;
    limit = read();
  }
  if (!limit) return undefined;
  const end = limit.end;
  const daughters = limit.clockAlternatives ?? limit.temporalAdjuncts;
  const times: string[] = [];
  for (const daughter of daughters) {
    if (!daughter.normalized) return undefined;
    times.push(daughter.normalized);
  }
  if (time?.span) {
    const last = daughters[daughters.length - 1].span?.end;
    let after = first + 1;
    while (after < frame.args.length && frame.args[after].role === AdviceArgumentRole.Time &&
        last !== undefined && (frame.args[after].span?.end ?? Infinity) <= last) after++;
    if (frame.args[after - 1].span?.end !== last) return undefined;
    frame.args.splice(first, after - first, ...limit.temporalAdjuncts);
  } else {
    frame.args.push(...limit.temporalAdjuncts);
    if (adjacent !== undefined && start > 0) {
      frame.span.start = offset + parts[start].sourceStart;
      frame.sourceText = input.slice(parts[start].sourceStart, frame.span.end - offset);
    }
  }
  return { ...rangeFor(parts, start, time ? end : adjacent ?? end, offset), times };
}

/** Use the selected clock-list construction to establish complete wording
 * coverage. A partial match cannot prove a trailing clinical qualifier. */
export function suppliedClockWindows(
  text: string, selectedLocale?: string, wordingOnly = false
): AdviceArgument["clockAlternatives"] {
  const parts = lexInput(text, undefined, selectedLocale);
  const end = semanticArgumentBounds(parts, 0, parts.length).endExclusive;
  let selected = referenceClocksAt(parts, 0, text, 0, undefined, true);
  if (selected?.extent !== end) {
    const lead = clockMeasureAt(parts, 0, text, 0, wordingOnly);
    if (!lead) return undefined;
    selected = referenceClocksAt(parts, lead.end, text, 0, undefined, true, undefined, lead.duration.quantity);
    if (selected?.extent !== end) return undefined;
  }
  // A disjunction already owns its grouping. Otherwise all the selected
  // limits are simultaneous bounds of the same window.
  return selected.args[0].clockAlternatives ?? clockWindowsFromLimits(selected.args);
}

/** An alternative with its own complete Amount can borrow the selected
 * administration predicate. Only the local dose and clock limit become
 * its arguments; both keep their actual source coordinates. */
export function alternativeDoseClock(
  text: string, parts: Lexeme[], options: ParseOptions | undefined, donor: AdviceFrame
): InstructionActionProgram | undefined {
  if (donor.force !== AdviceForce.Sequence || donor.polarity || donor.modality ||
      donor.predicate.semanticClass !== "administration" ||
      !definitionCanRepresentPrimaryAdministration(getMedicationInstructionAction(donor.predicate.lemma, options)) ||
      !donor.args.some(a => a.role === AdviceArgumentRole.Amount && a.quantity)) return;
  const end = semanticArgumentBounds(parts, 0, parts.length).endExclusive;
  const amount = parseQuantityArgument(parts, 0, end, text, 0, options);
  if (!amount?.span || amount.span.start || !amount.quantity?.unit) return;
  const at = partIndexAfterAbsoluteSourceEnd(parts, amount.span.end, 0, 0);
  if (at === undefined || at >= end) return;
  const start = cadenceNominalEnd({ tokens: parts, options }, at) ?? at;
  if (start >= end) return;
  const clock = elapsedClockAt(parts, start, actionArgumentRelation(key(parts[start])), text, 0, options);
  if (!clock || semanticArgumentBounds(parts, start, clock.end).endExclusive !== end) return;
  const times: string[] = [];
  for (const time of clock.clockAlternatives ?? clock.temporalAdjuncts) {
    if (!time.normalized) return;
    times.push(time.normalized);
  }
  // The omitted head still has a complete local complement. The
  // patient instruction must retain its limit alongside the quantity.
  const span = rangeFor(parts, 0, end, 0);
  const frame: AdviceFrame = {
    force: donor.force, predicate: donor.predicate, sequenceIndex: 0,
    args: [amount, ...clock.temporalAdjuncts], span, sourceText: text.slice(span.start, span.end)
  };
  return { frames: [frame], relativeClocks: new Map([[frame, { ...rangeFor(parts, start, end, 0), times }]]) };
}

function clockWindowsFromLimits(args: AdviceArgument[], conjuncts?: ReadonlySet<number>): AdviceArgument["clockAlternatives"] {
  const windows: NonNullable<AdviceArgument["clockAlternatives"]> = [];
  for (let i = 0; i < args.length; i++) {
    const limit = args[i];
    if (!limit.normalized || limit.relation !== AdviceRelation.Before && limit.relation !== AdviceRelation.After)
      return undefined;
    const window = !conjuncts || conjuncts.has(i) ? windows[windows.length - 1] : undefined;
    const limits = window ? window.and ??= [] : windows;
    limits.push({ relation: limit.relation, time: limit.normalized,
      ...(limit.quantity ? { quantity: limit.quantity } : {}) });
  }
  return windows;
}

/** The second of day a measured or plain clock limit actually bounds. */
function boundSeconds(clock: string, quantity: AdviceArgument["quantity"], before: boolean): number {
  const [hour, minute, second = 0] = clock.split(":").map(Number);
  return hour * 3600 + minute * 60 + second + (measuredClockShiftSeconds(quantity, before, true) || 0);
}

function referenceClocksAt(
  parts: Lexeme[], start: number, input: string, offset: number, options?: ParseOptions, relativeLimits = false,
  governedTimeEnd?: number, initialMeasure?: AdviceArgument["quantity"]
): { args: AdviceArgument[]; end: number; extent: number; clockAlternatives?: AdviceArgument[] } | undefined {
  let args: AdviceArgument[] | undefined;
  let next = start, end = start, extent = start;
  let relation: AdviceRelation | undefined;
  let alternative = false;
  let conjuncts: Set<number> | undefined;
  let provisionalNoon = false;
  const firstClockStart = relativeLimits || CLOCK_LEAD_TOKENS.has(key(parts[start])) ? start + 1 : start;
  while (next < parts.length) {
    // A new measure requires its own governor. A bare clock inherits
    // both relation and displacement from the active governor.
    const measured = relativeLimits && args?.length ? clockMeasureAt(parts, next, input, offset) : undefined;
    const at = measured?.end ?? next;
    const lead = key(parts[at]);
    const selectedRelation = relativeLimits ? actionArgumentRelation(lead) : undefined;
    const hasLead = relativeLimits
      ? selectedRelation === AdviceRelation.Before || selectedRelation === AdviceRelation.After
      : CLOCK_LEAD_TOKENS.has(lead);
    if (at !== next && !hasLead) break;
    const clockStart = hasLead ? at + 1 : at;
    // After a separator a decimal with its own dose unit starts a new amount.
    if (args?.length && !hasLead && parts[clockStart]?.original.includes(".") &&
        medicationAmountAt({ tokens: parts, options }, clockStart)?.unit) break;
    let clock = parseClockAt(parts, clockStart);
    if (!clock && relativeLimits && hasLead && !options?.eventClock?.[EventTiming.Noon]) {
      // A leading Noon is provisional until a second clock completes
      // the list. A standalone or configured Event keeps its own timing.
      const limit = eventTimingExpressionAt(parts, clockStart);
      if (limit?.timing === EventTiming.Noon) {
        if (!args) provisionalNoon = true;
        clock = { value: "12:00:00", tokens: parts.slice(clockStart, clockStart + limit.length), secondsSpecified: false };
      }
    }
    if (!clock) break;
    if (args?.length) {
      // An explicit coordinator after punctuation owns the link. A
      // bare separator can also separate options in an alternative list.
      const link = key(parts[next - 1]);
      const connector = coordinationConnectorKind(link);
      if (connector === "disjunction") alternative = true;
      else if (relativeLimits && (connector === "conjunction" ||
          LIST_SEPARATORS.has(link) && (relation === AdviceRelation.After && selectedRelation === AdviceRelation.Before ||
          // The reverse order closes the same window when its bounds overlap.
          relation === AdviceRelation.Before && selectedRelation === AdviceRelation.After &&
            boundSeconds(clock.value, measured?.duration.quantity, false) <
              boundSeconds(args[args.length - 1].normalized!, args[args.length - 1].quantity, true))))
        (conjuncts ??= new Set()).add(args.length);
    }
    if (hasLead) {
      relation = selectedRelation ?? actionArgumentRelation(lead);
      if (args?.length) initialMeasure = measured?.duration.quantity;
    }
    end = clockStart + clock.tokens.length;
    // The lexer can consume suffix punctuation outside the semantic extent.
    const bounds = semanticArgumentBounds(parts, clockStart, end);
    extent = bounds.endExclusive;
    (args ??= []).push({
      // Only lexical clock tokens are in this range. Retain punctuation
      // owned by a registered suffix so its text still proves the clock.
      role: AdviceArgumentRole.Time, text: sourceFor(parts, measured ? next : clockStart, end, input),
      normalized: clock.value,
      relation, span: rangeFor(parts, measured ? next : bounds.start, extent, offset),
      ...(initialMeasure ? { quantity: { ...initialMeasure } } : {})
    });
    // A connector belongs to the list only after the next complete clock
    // has been read. A following action remains available to coordination.
    if (!isClockListSeparator(key(parts[end])) &&
          coordinationConnectorKind(key(parts[end])) !== "disjunction") break;
    next = end + 1;
    if (parts[end]?.original === "," && coordinationConnectorKind(key(parts[next])) !== "unknown") next++;
  }
  if (provisionalNoon && (!args || args.length < 2)) return;
  if (args && (alternative || args.length > 1 && extent === governedTimeEnd)) {
    // Preserve the original connector on a governed Time or an alternative.
    // Other referenced Activities still receive individual conjunctive clocks.
    // Alternative limits may have opposite governors. Preserve the whole
    // choice as authored Time wording without assigning either relation to both.
    if (relativeLimits && alternative) {
      // A registered clock suffix may end with its own period. The clock
      // reader consumed it, unlike punctuation following the complete list.
      const span = rangeFor(parts, start, end, offset);
      const clockAlternatives = clockWindowsFromLimits(args, conjuncts ?? new Set<number>());
      if (!clockAlternatives) return undefined;
      return { args: [{ role: AdviceArgumentRole.Time, span, clockAlternatives,
        text: input.slice(parts[start].sourceStart, parts[end - 1].sourceEnd) }], end, extent,
        clockAlternatives: args };
    }
    const complete = argumentFromParts(parts, firstClockStart, extent, input, AdviceArgumentRole.Time, options);
    if (!complete) return undefined;
    args = [{ ...complete, role: AdviceArgumentRole.Time, relation: args[0].relation,
      span: rangeFor(parts, firstClockStart, extent, offset) }];
  }
  return args && { args, end, extent };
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
  const cadenceEnd = (at: number) => cadenceNominalEnd(context, at) ?? weekdayNominalAt(context, at)?.end;
  const leadingCadenceEnd = cadenceEnd(doseEnd);
  const clocks = referenceClocksAt(parts, leadingCadenceEnd ?? doseEnd, input, offset, options);
  const trailingCadenceStart = clocks
    ? clocks.end + (parts[clocks.end]?.original === "," ? 1 : 0) : undefined;
  const trailingCadenceEnd = trailingCadenceStart !== undefined && leadingCadenceEnd === undefined
    ? cadenceEnd(trailingCadenceStart) : undefined;
  let end = trailingCadenceEnd ?? clocks?.end ?? leadingCadenceEnd;
  if (!clocks) {
    const eventStart = leadingCadenceEnd ?? doseEnd;
    const timeStart = EVENT_PREPOSITIONS.has(key(parts[eventStart])) ? eventStart + 1 : eventStart;
    const event = eventTimingExpressionAt(parts, timeStart);
    if (event) end = timeStart + event.length;
  }
  const referenceEnd = end ?? doseEnd;
  const reference: MeasuredTemporalReference = rangeFor(parts, start, referenceEnd, offset);
  if (end !== undefined) reference.timing = rangeFor(parts, doseEnd, referenceEnd, offset);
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
    // An embedded activity owns the semantic span of each clock.
    // Suffix punctuation can also separate it from the next action.
    for (const arg of args) if (arg.span && arg.text.length > arg.span.end - arg.span.start)
      arg.text = input.slice(arg.span.start - offset, arg.span.end - offset);
    const cadenceEnd = leadingCadenceEnd ?? trailingCadenceEnd;
    if (cadenceEnd !== undefined) {
      const cadenceStart = leadingCadenceEnd !== undefined ? doseEnd : trailingCadenceStart!;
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
      actionHasLocalRelationBefore(parts, actionStart, index)) return undefined;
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
        temporalAdjuncts: [{ ...activity, relation, span: rangeFor(parts, start, end, offset) }]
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
      const prefixed = prefixedActionAt(parts, cursor, options);
      if (prefixed?.explicitDirective) break;
      const head = bareHead || afterComma
        ? prefixed?.match ?? actionMatchAt(parts, cursor, options) : undefined;
      if (head) {
        // A further registered action, including its selected preposed modifier,
        // is another daughter of this list rather than an independent directive.
        cursor = (prefixed?.actionIndex ?? cursor) + head.length - 1;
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
        ACTION_SEQUENCE_MARKERS.has(key(parts[daughter]))) continue;
    const prefixed = prefixedActionAt(parts, daughter, options);
    if (prefixed?.explicitDirective) continue;
    if (bareHead || directObject && afterComma || prefixed?.match || actionMatchAt(parts, daughter, options)) {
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

/** Keep a complete medication reference available to the conditional
 * target binder. A clock alone cannot turn an unknown object into a dose. */
function boundedWithholdingObject(
  parts: Lexeme[], start: number, end: number, frame: AdviceFrame,
  definition: ActionDefinition | undefined, input: string, options?: ParseOptions
): boolean {
  if (!isMedicationWithholdingHeadCandidate(definition, frame.polarity === AdvicePolarity.Negate)) return false;
  const words = parts.slice(start, end).map(key);
  if (isMedicationDoseSlotNominal(words, options)) return true;
  const clockStart = INSTRUCTION_NOMINAL_ARTICLES.has(words[0]) ? start + 1 : start;
  const clock = parseClockAt(parts, clockStart, end);
  if (clock && clockStart + clock.tokens.length < end &&
      medicationDoseSlotNominalEnd(words.slice(clockStart - start + clock.tokens.length), options, false) ===
        end - clockStart - clock.tokens.length) return true;
  // The pronoun is a reference only alongside a selected Time. The existing
  // guard still verifies that it actually selects an authored dose slot.
  return frame.args.some(arg => arg.role === AdviceArgumentRole.Time && !!arg.normalized) &&
    frame.args.every(arg => arg.relation || !unresolvedObjectArgument(arg) ||
      arg.text === parts[start]?.original && medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(input))
        .medicationTargetReferences?.has(words[0]));
}

// A complete observation nominal and cadence under an unregistered head
// own their source without inheriting an adjacent medication unit or code.
function observationEnd(parts: Lexeme[], index: number, options?: ParseOptions): number | undefined {
  let noun = index + 1;
  if (doseNumberValue(parts[noun]) !== undefined) {
    if (medicationAmountAt({ tokens: parts, options }, noun)?.unit) return;
    noun++;
    if (POST_QUANTITY_MODIFIERS.has(key(parts[noun]))) noun++;
  } else if (EVENT_ARTICLE_TOKENS.has(key(parts[noun]))) noun++;
  while (OBSERVATION_MODIFIERS.has(key(parts[noun])) &&
      (OBSERVATION_MODIFIERS.has(key(parts[noun + 1])) || OBSERVATION_HEADS.has(key(parts[noun + 1])))) noun++;
  if (!OBSERVATION_HEADS.has(key(parts[noun]))) return;
  const before = DURATION_LEAD_TOKENS.has(key(parts[noun + 1])) ? durationNominalAt(parts, noun + 1) : undefined;
  if (before) return cadenceNominalEnd({ tokens: parts, options }, noun + 1 + before.tokens.length);
  return observationCadenceEnd(parts, noun + 1, options);
}

function observationCadenceEnd(parts: Lexeme[], index: number, options?: ParseOptions): number | undefined {
  const stop = cadenceNominalEnd({ tokens: parts, options }, index);
  if (stop === undefined) return;
  const duration = DURATION_LEAD_TOKENS.has(key(parts[stop])) ? durationNominalAt(parts, stop) : undefined;
  return stop + (duration?.tokens.length ?? 0);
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
  relativeClocks?: Map<AdviceFrame, TextRange & { times: string[] }>;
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

function actionActivityForm(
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

function hasMeasuredAmount(frame: AdviceFrame): boolean {
  return frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity);
}

function hasPositiveAmount(frame: AdviceFrame): boolean {
  return frame.polarity !== AdvicePolarity.Negate && hasMeasuredAmount(frame);
}

const CARE_STEP_CLASSES: ReadonlySet<string> = new Set(["replace", "cleanse"]);

/** Changing a dressing or cleaning a wound: care beside the medicine, never a way to give it. */
export function isCareStep(frame: AdviceFrame, definition: ActionDefinition | undefined): boolean {
  return CARE_STEP_CLASSES.has(frame.predicate.semanticClass ?? "") && Boolean(definition) && !definition!.administrationMethod;
}

/** A separate observation, contact or repeat object owns its cadence. Bare repeat,
 * a medication amount and a recipient change retain the administration reading. */
function attachProcedureCadence(
  frame: AdviceFrame, parts: Lexeme[], argumentStart: number, end: number,
  sourceText: string, baseOffset: number, options?: ParseOptions
): number {
  const before = DURATION_LEAD_TOKENS.has(key(parts[end]))
    ? durationArgumentAt(parts, end, parts.length, sourceText, baseOffset) : undefined;
  const cadenceStart = before?.span
    ? partIndexAfterAbsoluteSourceEnd(parts, before.span.end, baseOffset, end) : end;
  if (cadenceStart === undefined) return end;
  const stop = cadenceNominalEnd({ tokens: parts, options }, cadenceStart);
  if (stop === undefined) return end;
  const communication = frame.predicate.semanticClass === "communicate" || frame.predicate.semanticClass === "follow-up";
  if (frame.polarity !== AdvicePolarity.Negate && !communication) {
    const object = frame.args[0];
    // Care of a wound or its dressing owns its own recurrence once the sentence
    // closes there; "clean daily and apply ..." still times the medicine.
    const care = CARE_STEP_CLASSES.has(frame.predicate.semanticClass ?? "");
    if (object.relation || object.quantity || care && (object.conceptId === "patch" ||
          !object.conceptId && frame.predicate.semanticClass !== "replace" ||
          stop < parts.length && !/^[.;]$/u.test(parts[stop].original)) ||
        !care && object.role !== AdviceArgumentRole.Activity && object.role !== AdviceArgumentRole.Object) return end;
    if (object.role === AdviceArgumentRole.Object) {
      if (isMedicationDosageFormConcept(object.conceptId) || !actionHasIndependentComplement(frame) ||
          medicationCourseTargetFromParts(parts, argumentStart, end, sourceText, baseOffset, options)) return end;
      if (argumentStart + 1 === end) {
        const word = key(parts[argumentStart]);
        if (MEDICATION_OBJECT_MODIFIERS.has(word) || medicationConditionLexicalFeatures(
            options?.locale ?? inferMedicationLocale(sourceText)).medicationTargetReferences?.has(word)) return end;
      }
    }
  }
  if (before) pushArgument(frame.args, { ...before, relation: AdviceRelation.For });
  const span = rangeFor(parts, cadenceStart, stop, baseOffset);
  pushArgument(frame.args, { role: AdviceArgumentRole.Time, span,
    text: sourceText.slice(span.start - baseOffset, span.end - baseOffset) });
  end = stop;
  // A local recurrence can have its own exact clocks or governed limits.
  // Keep these daughters together so they cannot schedule a separate dose.
  if (end < parts.length) {
    const start = parts[end].original === "," ? end + 1 : end;
    // A decimal amount with its own unit belongs to the next dose.
    // A bare dotted point still participates in the ordinary clock grammar.
    const clocks = elapsedClockAt(parts, start, actionArgumentRelation(key(parts[start])), sourceText, baseOffset, options) ??
      (medicationAmountAt({ tokens: parts, options }, start)?.unit ? undefined
        : referenceClocksAt(parts, start, sourceText, baseOffset, options));
    if (clocks && (start === end || elapsedArgumentEndsAt(parts, clocks.end, options))) {
      for (const arg of "args" in clocks ? clocks.args : clocks.temporalAdjuncts) pushArgument(frame.args, arg);
      end = clocks.end;
    }
  }
  const activity = semanticActivityWindowAt({ tokens: parts, options }, end, true);
  if (activity) {
    const activityEnd = end + activity.tokens.length;
    const args = timeArgumentsFromParts(parts, end + 1, activityEnd, sourceText, baseOffset,
      activity.relation === AdviceRelation.Before ? AdviceRelation.Before : AdviceRelation.After, activityEnd, options);
    if (args?.length) {
      for (const arg of args) pushArgument(frame.args, arg);
      end = activityEnd;
    }
  }
  if (DURATION_LEAD_TOKENS.has(key(parts[end]))) {
    const duration = durationArgumentAt(parts, end, parts.length, sourceText, baseOffset);
    const finish = duration?.span && partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, baseOffset, end);
    if (duration && finish !== undefined) {
      pushArgument(frame.args, { ...duration, relation: AdviceRelation.For });
      end = finish;
    }
  }
  frame.span = { start: frame.span.start, end: baseOffset + parts[end - 1].sourceEnd };
  frame.sourceText = sourceText.slice(frame.span.start - baseOffset, frame.span.end - baseOffset);
  return end;
}

export function parseInstructionActionProgram(
  sourceText: string,
  baseOffset = 0,
  options?: ParseOptions,
  parts = lexInput(sourceText, options)
): InstructionActionProgram {
  const frames: AdviceFrame[] = [];
  let opaqueSpans: CanonicalSourceSpan[] | undefined;
  let interleavedCadences: Map<AdviceFrame, InterleavedCadence> | undefined;
  let openOpaqueDirective: CanonicalSourceSpan | undefined;
  let pendingOpaque: { firstFrame: number; start: number; tailStart: number; unresolvedLink?: true } | undefined;
  // The current selected Without constituent can be realized as an Activity
  // under a prohibition or as subordinate prohibitions under a positive head.
  let withoutComplementEnd: number | undefined;
  let cursor = 0;
  let actionSearchStart = 0;
  let sequenceIndex = 0;

  while (cursor < parts.length) {
    let start = -1;
    let negative = false;
    let governedProcedure: ActionMatch | undefined;
    let selectedPrefix: ActionDirectiveSelection | undefined;
    let left = frames[frames.length - 1];
    let unownedWithout: number | undefined;
    let governedActivity = false;
    for (let index = Math.max(cursor, actionSearchStart); index < parts.length; index += 1) {
      // A complete typed maximum owns its negative lexical lead and amount.
      // It cannot become an unknown prohibition merely because its head is
      // not a procedural action; incomplete maxima retain ordinary fallback.
      if (MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[index]))) {
        const context = { tokens: parts, options };
        const head = maximumCountLeadAt(context, index);
        const maximum = head && (maximumDosePerPeriodAt(context, index, head) ??
          maximumOccurrenceAt(context, index, head));
        if (maximum?.headStart === index) {
          index += maximum.tokens.length - 1;
          continue;
        }
      }
      if (openOpaqueDirective && (/^[;.!?]$/u.test(key(parts[index])) || ACTION_SEQUENCE_MARKERS.has(key(parts[index])))) {
        extendOpaqueDirective(openOpaqueDirective, parts, index, sourceText, baseOffset);
        openOpaqueDirective = undefined;
      }
      const coordinatedPrefix = Boolean(left && key(parts[index - 1]) === "," &&
        (left.relation === AdviceRelation.Without || withoutComplementEnd === left.span.end ||
          left.polarity === AdvicePolarity.Negate || unownedWithout !== undefined) &&
        withinActionDirectiveScope(parts, left.span.end, baseOffset + parts[index].sourceStart, baseOffset));
      const prefixed = prefixedActionAt(parts, index, options, true, coordinatedPrefix);
      if (prefixed?.match) {
        start = index;
        selectedPrefix = prefixed;
        negative = prefixed.polarity === AdvicePolarity.Negate;
        break;
      }
      const match = actionMatchAt(parts, index, options, true);
      if (match && !actionCandidateIsDoseUnit(parts, index, options) &&
          !actionCandidateIsAnchoredSiteModifier(parts, index, options)) {
        start = index;
        if (match.definition.procedural && relationHasGrammarFeature(
            resolveActionRelationSurface(key(parts[index - 1])), "activityFallback")) governedProcedure = match;
        break;
      }
      if (prefixed) {
        // A registered standalone head owns its nominal before an unresolved
        // directive-prefix fallback (e.g. an avoidance head with an object).
        start = index;
        selectedPrefix = prefixed;
        negative = prefixed.polarity === AdvicePolarity.Negate;
        break;
      }
      if (left && resolveAdviceRelationSurface(key(parts[index])) === AdviceRelation.Without &&
          withinActionDirectiveScope(parts, left.span.end, baseOffset + parts[index].sourceStart, baseOffset))
        unownedWithout = index;
      if (!match && OBSERVATION_LEADS.has(key(parts[index])) && actionAtDirectiveBoundary(parts, index)) {
        const finish = observationEnd(parts, index, options);
        if (finish !== undefined) {
          const lead = ACTION_SEQUENCE_MARKERS.has(key(parts[index - 1])) ||
            ACTION_COORDINATION_CONNECTORS.has(key(parts[index - 1])) ? index - 1 : index;
          const span = rangeFor(parts, lead, finish, baseOffset);
          (opaqueSpans ??= []).push({ ...span, text: sourceText.slice(span.start - baseOffset, span.end - baseOffset) });
          index = finish - 1;
          continue;
        }
      }
      if (!match && isUnregisteredGovernedActivity(parts, index, options, sourceText)) {
        // Registered event expressions remain owned by timing, including their
        // local relation, coordinated alternatives and following course bound.
        // The governor already licenses an Activity, even when its complete
        // source head is not a registered imperative. Reuse the same bounded
        // complement walk; do not promote its later anatomy or material.
        start = index;
        governedActivity = true;
        break;
      }
    }
    actionSearchStart = 0;
    if (start < 0) {
      if (openOpaqueDirective) extendOpaqueDirective(openOpaqueDirective, parts, parts.length, sourceText, baseOffset);
      break;
    }

    const prefixed = selectedPrefix;
    const actionStart = prefixed?.actionIndex ?? start;
    const startingMatch = prefixed?.match ?? governedProcedure ?? actionMatchAt(parts, actionStart, options);
    let argumentStart = actionStart + (startingMatch?.length ?? 1);
    const governedEventNominal = governedActivity
      ? activityEventNominalAt({ tokens: parts, options }, start) : undefined;
    const precedingCoordinator = ACTION_COORDINATION_CONNECTORS.has(key(parts[start - 1])) || key(parts[start - 1]) === ",";
    const unownedCoordination = unownedWithout !== undefined && !precedingCoordinator
      ? actionListCoordination(parts, start, start, argumentStart, options) : "unknown";
    if (left && unownedWithout !== undefined && start > unownedWithout + 1 &&
        (precedingCoordinator || unownedCoordination === "conjunction" || unownedCoordination === "disjunction") &&
        withinActionDirectiveScope(parts, left.span.end, baseOffset + parts[start].sourceStart, baseOffset)) {
      // Regimen timing may close the head before this governor. Resolve only
      // its still-unowned nominal through the same argument owner, then let
      // the existing Activity coordination decide whether a daughter belongs.
      const nominalEnd = precedingCoordinator ? start - 1 : start;
      const argument = argumentFromParts(parts, unownedWithout + 1, nominalEnd, sourceText, undefined, options);
      if (argument && unresolvedObjectArgument(argument)) {
        argument.relation = AdviceRelation.Without;
        argument.span = trimActionRange(sourceText,
          rangeFor(parts, unownedWithout + 1, nominalEnd, baseOffset), baseOffset);
        left = { ...left, relation: left.relation ?? AdviceRelation.Without,
          args: [...left.args, argument], span: { ...left.span, end: argument.span.end },
          sourceText: sourceText.slice(left.span.start - baseOffset, argument.span.end - baseOffset) };
        frames[frames.length - 1] = left;
        cursor = nominalEnd;
      }
    }
    const lastArgument = left?.args[left.args.length - 1];
    const previousWithout = lastArgument?.relation === AdviceRelation.Without &&
        (lastArgument.role === AdviceArgumentRole.Activity || unresolvedObjectArgument(lastArgument))
      ? lastArgument : left?.relation === AdviceRelation.Without
        ? left.args.find(arg => arg.relation === AdviceRelation.Without &&
          (arg.role === AdviceArgumentRole.Activity || unresolvedObjectArgument(arg)))
        : undefined;
    const hasWithoutComplement = Boolean(previousWithout && previousWithout.span?.end === left?.span.end);
    const activeWithout = Boolean(left && (hasWithoutComplement || withoutComplementEnd === left.span.end));
    const opaqueDirective = Boolean(prefixed && !prefixed.match);
    const connector = parts.slice(cursor, start);
    const complementLead = connector[connector.length - 1];
    const complementRelation = complementLead
      ? resolveAdviceRelationSurface(key(complementLead)) : undefined;
    const scopedWithout = Boolean(left && !prefixed?.explicitDirective && complementRelation === AdviceRelation.Without &&
      withinActionDirectiveScope(parts, left.span.end, baseOffset + complementLead.sourceStart, baseOffset));
    const scopedPrefix = prefixed?.requiresCoordination;
    const activityCoordination = left && (!prefixed?.explicitDirective || scopedPrefix) && activeWithout &&
      withinActionDirectiveScope(parts, left.span.end, baseOffset + parts[start].sourceStart, baseOffset)
      ? key(parts[start - 1]) === "," ? "conjunction"
        : actionListCoordination(parts, cursor, start, argumentStart, options)
      : "unknown";
    const continuesWithout = activityCoordination === "conjunction" || activityCoordination === "disjunction";
    const activityFormKind = continuesWithout ? actionActivityForm(
      parts, actionStart, argumentStart, startingMatch?.definition, options) : undefined;
    const argumentSourceStart = parts[argumentStart]?.sourceStart ?? sourceText.length;
    const alternative = startingMatch && isMedicationWithholdingHeadCandidate(startingMatch.definition, negative)
      ? medicationConditionLexicalFeatures(options?.locale ?? inferMedicationLocale(sourceText)).boundaries.alternative
        .exec(sourceText.slice(argumentSourceStart)) : undefined;
    const alternativeStart = alternative ? argumentSourceStart + alternative.index : undefined;
    const measuredReference = left && interleavedCadences?.get(left)?.measuredReference;
    const reference = measuredReference?.start === baseOffset + parts[start].sourceStart ? measuredReference : undefined;
    // Build the referenced action up to its already selected timing. The
    // same clock and optional cadence are attached after the amount.
    let end = reference?.clockTiming?.startIndex ?? parts.length;
    let opaqueRegimenBoundary = false;
    let localWithoutGovernor = false;
    let nominalComplementOwned = false;
    let firstAdministrationTime: AdviceArgument | undefined;
    const admitsInterleavedElapsed = (startingMatch?.definition.argumentParser === "amount-duration" ||
      startingMatch?.definition.argumentParser === "site-relation" && startingMatch.definition.acceptsAmount) &&
      !negative && !scopedWithout && !activeWithout;
    let interleaved: ReturnType<typeof elapsedAfterCadence>;
    let untilCadence: TextRange | undefined;
    let selectedElapsed: SelectedElapsedArguments | undefined;
    let authoredBoundStart: number | undefined;
    let followingActionStart: number | undefined;
    let followingAmountStart: number | undefined;
    for (let index = argumentStart; index < end; index += 1) {
      // A leading course bound can precede its recurrence. Require both
      // complete constituents so a FOR object, a procedural duration, or
      // a prohibition cannot donate a medication schedule.
      if (index === argumentStart && startingMatch?.definition.semanticClass === "repeat" &&
          !negative && !scopedWithout && !activeWithout) {
        const context = { tokens: parts, options };
        const lower = key(parts[index]);
        const marked = markedOccurrenceAt(context, index, lower);
        const duration = !marked && DURATION_LEAD_TOKENS.has(lower)
          ? durationNominalAt(parts, index) : undefined;
        const maximumStart = DURATION_LEAD_TOKENS.has(lower) ? index + 1 : index;
        const maximum = !duration && !marked && MAXIMUM_COUNT_LEAD_FIRST_TOKENS.has(key(parts[maximumStart]))
          ? maximumOccurrenceAt(context, maximumStart) : undefined;
        const boundEnd = marked?.count !== undefined ? index + marked.tokens.length
          : duration ? index + duration.tokens.length
          : maximum?.headStart === maximumStart && !maximum.period ? maximumStart + maximum.tokens.length
          : undefined;
        if (additionalOccurrenceAt(context, index) !== undefined ||
            boundEnd !== undefined && cadenceNominalEnd(context, boundEnd) !== undefined) {
          end = index;
          break;
        }
      }
      // Let the ordinary scalar sign keep a supplemental modifier even
      // without a written unit. Only the prior dose can supply that unit.
      if (index === argumentStart && POST_QUANTITY_MODIFIERS.has(key(parts[index + 1])) &&
          !negative && !prefixed && definitionCanRepresentPrimaryAdministration(startingMatch?.definition) &&
          doseNumberValue(parts[index]) !== undefined &&
          cadenceNominalEnd({ tokens: parts, options }, index + 2) !== undefined) {
        end = index;
        break;
      }
      if (ACTION_COORDINATION_CONNECTORS.has(key(parts[index])) && OBSERVATION_LEADS.has(key(parts[index + 1])) &&
          !actionMatchAt(parts, index + 1, options, true) && observationEnd(parts, index + 1, options) !== undefined) {
        end = index;
        break;
      }
      if (alternativeStart !== undefined && parts[index].sourceStart >= alternativeStart) {
        end = index;
        break;
      }
      if (/^[;.!?]$/u.test(parts[index].lower)) {
        // A registered clock suffix owns its punctuation, just as in HPSG.
        if ([index - 2, index - 3].some(start => start >= argumentStart &&
            start + (parseClockAt(parts, start, index + 1)?.tokens.length ?? 0) === index + 1)) continue;
        // A selected amount valence keeps its measured nominal across unit
        // punctuation. A new imperative has no such quantity connector.
        if (startingMatch?.definition.acceptsAmount && dottedDoseUnitAt(parts, index - 1)) {
          if (instructionQuantityNominalStart(parts, index, parts.length) > index + 1) continue;
          // The unit period is internal to a measured preparation with its
          // own instrumental complement. A following directive stays separate.
          if (startingMatch.definition.argumentParser === "object-amount-material" && index + 2 < end &&
              relationHasGrammarFeature(actionArgumentRelation(key(parts[index + 1])) ??
                measuredInstrumentAt(parts, index + 1, startingMatch.definition, options), "accompanimentComplement") &&
              !actionMatchAt(parts, index + 2, options)) continue;
          if (!negative && startingMatch.definition.semanticClass === "repeat" &&
              hasRepeatDelay(parts, index + 1, options)) continue;
          // The measured abbreviation also precedes an independent cadence
          // inside this valence. Require the full following elapsed daughter
          // before passing the period, as for an ordinary quantity continuation.
          if (admitsInterleavedElapsed && !interleaved && authoredBoundStart === undefined) {
            interleaved = elapsedAfterCadence(parts, actionStart, argumentStart, index + 1, sourceText, baseOffset, options);
            if (interleaved) {
              index = interleaved.end - 1;
              continue;
            }
          }
        }
        end = index;
        break;
      }
      const currentKey = key(parts.slice(index, index + 1)[0]);
      if (index === argumentStart && currentKey === AdviceRelation.For &&
          startingMatch?.definition.argumentParserConfig?.medicationConditionEffect === "withhold" &&
          (administrationReasonAt(parts, index, options) ||
            parts.slice(index + 1, index + 5).some(p => /^(?:[<>≤≥=]|below|above|under|over)/iu.test(key(p))))) {
        end = index;
        break;
      }
      if (index > argumentStart && isMedicationWithholdingHeadCandidate(startingMatch?.definition, negative) &&
          actionArgumentRelation(currentKey) === AdviceRelation.For) {
        const context = { tokens: parts, options, limit: end };
        const purpose = timedMedicationActivityAt(context, index + 1);
        const amount = purpose && medicationAmountAt({ ...context, limit: index }, argumentStart);
        const competing = purpose && amount?.unit && actionMatchAt(parts, purpose.start, options);
        if (purpose && amount?.unit && amount.end <= index &&
            (!competing || purpose.start + competing.length === purpose.headEnd) &&
            !medicationAmountAt(context, purpose.end)?.unit &&
            (purpose.end === end || elapsedArgumentEndsAt(parts, purpose.end, options) ||
              actionArgumentRelation(key(parts[purpose.end])) ||
              weekdayNominalAt(context, purpose.end) ||
              cadenceNominalEnd(context, purpose.end) !== undefined ||
              medicationGuardLeadLexeme(sourceText.slice(parts[purpose.end].sourceStart), false,
                medicationConditionLexicalFeatures(options?.locale))?.start === 0)) {
          index = purpose.end - 1;
          continue;
        }
      }
      if (admitsInterleavedElapsed && !interleaved && authoredBoundStart === undefined &&
          DURATION_LEAD_TOKENS.has(currentKey) && !actionHasLocalRelationBefore(parts, actionStart, index)) {
        const match = shortProcedureDurationAt(parts, index, sourceText, baseOffset);
        const cadenceStart = match && (key(parts[match.end]) === "," ? match.end + 1 : match.end);
        const cadenceEnd = cadenceStart === undefined ? undefined : cadenceNominalEnd({ tokens: parts, options }, cadenceStart);
        if (match && cadenceStart !== undefined && cadenceEnd !== undefined) {
          const relation = actionArgumentRelation(key(parts[cadenceEnd]));
          const clock = elapsedClockAt(parts, cadenceEnd, relation, sourceText, baseOffset, options);
          if (clock) {
            interleaved = { duration: match.duration, ...clock, cadence: rangeFor(parts, cadenceStart, cadenceEnd, baseOffset) };
            index = clock.end - 1;
            continue;
          }
          const measuredReference = measuredTemporalReferenceAt(parts, cadenceEnd, relation, sourceText, baseOffset, options);
          if (measuredReference) {
            interleaved = { duration: match.duration, end: cadenceEnd,
              cadence: { ...rangeFor(parts, cadenceStart, cadenceEnd, baseOffset), measuredReference } };
            index = cadenceEnd - 1;
            continue;
          }
          // The completed action ends before its separate recurrence and any
          // following course. Keep the same Duration for frame construction.
          selectedElapsed = match;
          end = match.end;
          break;
        }
      }
      // An unresolved meal qualifier owns its complete governed nominal.
      // Close it at the existing meal head so following cadence, relation,
      // coordination and clocks remain independent chart daughters.
      if (governedActivity && index > start &&
          MEAL_RELATION_BY_TOKEN.has(key(parts[start - 1])) &&
          relatedEventTimingExpression([currentKey], "with") &&
          !actionHasLocalRelationBefore(parts, start, index)) {
        end = index + 1;
        break;
      }
      if (authoredBoundStart !== undefined &&
          relationHasGrammarFeature(actionArgumentRelation(currentKey), "conditionalTail")) {
        end = index;
        break;
      }
      if (startingMatch && (negative || startingMatch.definition.procedural) && BOUNDED_DURATION_RELATIONS.has(currentKey)) {
        const duration = clinicalDurationAt({ tokens: parts, options }, index + 1, true);
        const reference = duration && parts[duration.end + 1];
        if (duration && reference && BODY_SITE_PARTITIVE_CONNECTORS.has(key(parts[duration.end])) &&
            !/^[,;.!?:]$/u.test(reference.original) && !ACTION_SEQUENCE_MARKERS.has(key(reference))) {
          // The duration and this nominal head are one complement of the
          // selected action. Test following directive boundaries after it.
          authoredBoundStart ??= index;
          index = duration.end + 1;
          continue;
        }
      }
      if (resolveAdviceRelationSurface(currentKey) === AdviceRelation.Without) localWithoutGovernor = true;
      // A bare object/duration head is already a complete selected action.
      // Its following connector cannot begin an Object merely because the
      // coordinated advice has an unregistered head.
      if (index === argumentStart && ACTION_COORDINATION_CONNECTORS.has(currentKey) &&
          (startingMatch?.definition.argumentParser === "object-duration" ||
           startingMatch?.definition.argumentParser === "bare-duration" ||
           isMedicationWithholdingHeadCandidate(startingMatch?.definition, negative))) {
        end = index;
        break;
      }
      if (currentKey === "," && startingMatch?.definition.semanticClass === "communicate" &&
          !negative && !scopedWithout && !activeWithout) {
        const relation = actionArgumentRelation(key(parts[index + 1]));
        if (relation === AdviceRelation.Before || relation === AdviceRelation.After) {
          const clock = referenceClocksAt(parts, index + 1, sourceText, baseOffset, options, true);
          if (clock && measuredAdministrationAt(parts, clock.end + (key(parts[clock.end]) === "," ? 1 : 0), options)) {
            end = index;
            break;
          }
        }
      }
      if (currentKey === "," && startingMatch?.definition.argumentParser === "container-activity") {
        const relation = relationIndex(parts, index + 1, parts.length, options);
        const nominal = argumentFromParts(parts, index + 1, relation >= 0 ? relation : parts.length,
          sourceText, AdviceArgumentRole.Container, options);
        // A comma cannot turn a new opaque clause into a selected container.
        // Complete registered nominal and relational daughters retain priority.
        if (nominal?.role === AdviceArgumentRole.Container && !nominal.conceptId &&
            !nominal.coding?.code && !nominal.codings?.length && !nominal.i18n) {
          end = index;
          break;
        }
      }
      // The selected first-dose Time owns later qualifiers on this action.
      // Resolve it only at the existing temporal/course boundary candidates.
      if (!firstAdministrationTime && !negative && !scopedWithout &&
          definitionCanRepresentPrimaryAdministration(startingMatch?.definition) &&
          (!startingMatch?.definition.argumentParser || startingMatch.definition.argumentParser === "default")) {
        if (relationHasGrammarFeature(resolveActionRelationSurface(currentKey), "activityFallback")) {
          const anchor = firstAdministrationAnchorAt(parts, index, parts.length, options);
          const duration = anchor
            ? durationArgumentAt(parts, anchor.end, parts.length, sourceText, baseOffset) : undefined;
          const measuredEnd = duration?.span && partIndexAfterAbsoluteSourceEnd(parts, duration.span.end, baseOffset);
          firstAdministrationTime = measuredFirstDoseArgumentFromParts(parts, argumentStart,
            measuredEnd ?? Math.min(parts.length, index + medicationInstructionConceptSpanLimit(currentKey, options)),
            sourceText, baseOffset, options, duration);
        } else if (DURATION_LEAD_TOKENS.has(currentKey))
          firstAdministrationTime = measuredFirstDoseArgumentFromParts(parts, argumentStart, index,
            sourceText, baseOffset, options);
      }
      if (firstAdministrationTime?.span && baseOffset + parts[index].sourceStart >= firstAdministrationTime.span.start &&
          baseOffset + parts[index].sourceEnd <= firstAdministrationTime.span.end) continue;
      // The same governed constituent is selected whether it precedes or
      // follows a medication cadence. Its internal WITH/IN stays local.
      const activityRelation = !negative && !scopedWithout &&
        definitionCanRepresentPrimaryAdministration(startingMatch?.definition)
        ? resolveActionRelationSurface(currentKey) : undefined;
      if (activityRelation && relationHasGrammarFeature(activityRelation, "activityFallback")) {
        const governed = actionMatchAt(parts, index + 1, options, true);
        if (governed?.definition.procedural && startingMatch?.definition.continuationLicenses?.some(license =>
          license.candidateAction === governed.definition.code && (license.previousConcepts?.indexOf(activityRelation) ?? -1) !== -1 &&
          !license.nextConcepts?.length)) {
          const targetEnd = index + 1 + governed.length;
          const boundary = key(parts[targetEnd]);
          // A bare, explicitly licensed action is this head's Activity. A
          // target with a separate dose or additional complement stays independent.
          if (!boundary || /^[,;.!?]$/u.test(boundary) || ACTION_SEQUENCE_MARKERS.has(boundary)) {
            index = targetEnd - 1;
            continue;
          }
        }
        if (governed?.definition.procedural || !governed) {
          const unknownActivity = !governed && isUnregisteredGovernedActivity(parts, index + 1, options, sourceText);
          const following = relationIndex(parts, index + 1, parts.length, options);
          const complementEnd = semanticArgumentBounds(parts, index,
            following < 0 ? parts.length : following).endExclusive;
          // Reuse the complete temporal constituent, including its selected
          // coordination, before inferring an unregistered procedure boundary.
          const temporal = timeArgumentsFromParts(parts, index + 1, parts.length,
            sourceText, baseOffset, activityRelation, complementEnd, options, false, true);
          const knownActivity = temporal?.some(argument => argument.role === AdviceArgumentRole.Activity);
          const knownTime = temporal?.some(argument => argument.role === AdviceArgumentRole.Time) ||
            resolveMedicationInstructionConcept(
              canonicalTokenRange(parts, index, complementEnd), options)?.role === AdviceArgumentRole.Time;
          const materialComplement = following >= 0 &&
            relationHasGrammarFeature(actionArgumentRelation(key(parts[following])), "accompanimentComplement") &&
            !eventTimingExpressionAt(parts, following + 1);
          const knownMeal = temporal?.some(argument => argument.role === AdviceArgumentRole.MealState) ||
            qualifiedMealStateNominalEnd(parts, index + 1, options, sourceText) !== undefined;
          if ((governed?.definition.procedural || unknownActivity || knownActivity) &&
              !knownTime && !knownMeal && (!knownActivity || materialComplement)) {
            const amount = parseQuantityArgument(parts, argumentStart, index, sourceText, baseOffset, options);
            const nominal = amount?.quantity ? undefined
              : argumentFromParts(parts, argumentStart, index, sourceText, undefined, options);
            // Registered qualitative amounts and manners are complete selected
            // administration nominals under the same preparation boundary.
            if (amount?.quantity || nominal?.role === AdviceArgumentRole.Amount || nominal?.role === AdviceArgumentRole.Manner ||
                resolveAdviceMannerModifier(canonicalTokenRange(parts, argumentStart, index))) {
              end = index;
              break;
            }
          }
        }
      }
      // A procedure with its own object keeps a bounded recurrence
      // in either order. Leave both timing daughters for the attachment
      // step, which checks the selected object's medication ownership.
      if (index > argumentStart && !scopedWithout && !activeWithout &&
          (startingMatch?.definition.semanticClass === "repeat" ||
           startingMatch?.definition.semanticClass === "measure" ||
           startingMatch?.definition.semanticClass === "observe" || startingMatch?.definition.semanticClass === "follow-up") &&
          DURATION_LEAD_TOKENS.has(key(parts[index])) && (!negative || frames.some(hasPositiveAmount))) {
        const duration = durationNominalAt(parts, index);
        if (duration && cadenceNominalEnd({ tokens: parts, options }, index + duration.tokens.length) !== undefined) {
          end = index;
          break;
        }
      }
      // The object of observation introduced by FOR is not an elapsed
      // measure. Keep the complete guarded instruction when the duration
      // parser would otherwise detach the interval from its symptom.
      if (startingMatch?.definition.semanticClass === "observe" && index > argumentStart + 1 &&
          actionArgumentRelation(key(parts[argumentStart])) === AdviceRelation.For &&
          !durationNominalAt(parts, argumentStart) && !negative && !prefixed) {
        const stop = observationCadenceEnd(parts, index, options);
        if (stop !== undefined) {
          end = stop;
          nominalComplementOwned = true;
          break;
        }
      }
      const opaqueTail = Boolean((opaqueDirective || openOpaqueDirective || pendingOpaque) && key(parts[index - 1]) === ",");
      const subordinateTail = scopedWithout || continuesWithout && (
        scopedPrefix || index === argumentStart && !startingMatch?.definition.argumentParserConfig?.implicitComplement ||
        activityFormKind === "nonfinite");
      if (opaqueTail && explicitDoseLexicalEnd(parts, index, options) !== undefined ||
          (!opaqueDirective || opaqueTail) && actionTailIsRegimenModifier(
            parts, actionStart, argumentStart, index, startingMatch?.definition, sourceText, options,
            negative || scopedWithout || activeWithout, Boolean(governedProcedure || governedActivity),
            Boolean(opaqueTail || subordinateTail), firstAdministrationTime)) {
        // Recurrence is an independent adjunct between a bare administration
        // head and its selected Immediate argument. Keep that argument under
        // the same valence; HPSG owns the recurrence and its attachment scope.
        if (index === argumentStart && !negative && !scopedWithout && !activeWithout &&
            definitionCanRepresentPrimaryAdministration(startingMatch?.definition) &&
            (!startingMatch?.definition.argumentParser || startingMatch.definition.argumentParser === "default")) {
          const cadenceEnd = cadenceNominalEnd({ tokens: parts, options }, index);
          if (cadenceEnd !== undefined && EVENT_TIMING_TOKENS[key(parts[cadenceEnd])] === EventTiming.Immediate) {
            argumentStart = cadenceEnd;
            index = cadenceEnd - 1;
            continue;
          }
        }
        // An independently selected cadence can intervene between a complete
        // medication Amount and its Until endpoint. The default valence still
        // requires the complete endpoint before selecting Time versus Result.
        if (!untilCadence && !negative && !scopedWithout && !activeWithout &&
            definitionCanRepresentPrimaryAdministration(startingMatch?.definition) &&
            (!startingMatch?.definition.argumentParser || startingMatch.definition.argumentParser === "default") &&
            !actionHasLocalRelationBefore(parts, actionStart, index) &&
            explicitDoseLexicalEnd(parts, argumentStart, options, index) === index) {
          const cadenceEnd = cadenceNominalEnd({ tokens: parts, options }, index);
          if (cadenceEnd !== undefined && actionArgumentRelation(key(parts[cadenceEnd])) === AdviceRelation.Until) {
            let endpointStart = cadenceEnd + 1;
            while (EVENT_ARTICLE_TOKENS.has(key(parts[endpointStart]))) endpointStart++;
            const endpointEvent = eventTimingExpressionAt(parts, endpointStart);
            const endpointClock = !endpointEvent ? parseClockAt(parts, endpointStart) : undefined;
            const endNominal = endpointClock
              ? courseEndNominalAt({ tokens: parts, options }, cadenceEnd) : undefined;
            if (endpointEvent || endpointClock && !endNominal?.definition && !endNominal?.relativeDay) {
              untilCadence = rangeFor(parts, index, cadenceEnd, baseOffset);
              index = cadenceEnd - 1;
              continue;
            }
          }
        }
        // A complete independent cadence may precede a short Duration under
        // the declared Amount–Duration valence. The cadence still belongs to
        // the regimen. Only the governed elapsed daughter belongs to the action.
        if (admitsInterleavedElapsed && !interleaved && authoredBoundStart === undefined) {
          interleaved = elapsedAfterCadence(parts, actionStart, argumentStart, index, sourceText, baseOffset, options);
          if (interleaved) {
            index = interleaved.end - 1;
            continue;
          }
        }
        end = index;
        opaqueRegimenBoundary = Boolean(opaqueDirective || openOpaqueDirective);
        break;
      }
      // A typed dose after a temporal governor supplies its own administration
      // event. The procedure keeps its complete selected head and arguments.
      // Plain nominal coordination still requires the existing resolved site.
      if (startingMatch?.definition.procedural) {
        const temporalLink = relationHasSemanticClass(resolveActionRelationSurface(currentKey), "temporal");
        if ((temporalLink ||
             (startingMatch.definition.argumentParser === "site-relation" ||
              startingMatch.definition.argumentParser === "site") &&
              (coordinationConnectorKind(currentKey) === "conjunction" || currentKey === ",")) &&
            explicitDoseLexicalEnd(parts, index + 1, options) !== undefined &&
            !(temporalLink && givenDoseEnd(parts, index + 1, options) !== undefined) &&
            (temporalLink ? !durationArgumentAt(parts, index + 1, parts.length, sourceText, 0) :
              index > argumentStart && codingFromSite(sourceText.slice(
                parts[argumentStart].sourceStart, parts[index].sourceStart).trim(), options))) {
          end = index;
          break;
        }
      }
      if (ACTION_SEQUENCE_MARKERS.has(currentKey)) {
        const previousKey = key(parts.slice(index - 1, index)[0]);
        end = ACTION_COORDINATION_CONNECTORS.has(previousKey) ? index - 1 : index;
        break;
      }
      if (
        /^[,;:]$/u.test(currentKey) &&
        INSTRUCTION_START_WORDS.has(key(parts[index + 1])) &&
        !(currentKey === "," && (actionCandidateIsAnchoredSiteModifier(parts, index + 1, options) ||
          actionCandidateBelongsToCurrentFrame(
            parts, index + 1, argumentStart, startingMatch?.definition, sourceText, options
          )))
      ) {
        end = index;
        break;
      }
      if (
        ACTION_DIRECTIVE_BOUNDARIES.has(currentKey) &&
        ACTION_DIRECTIVE_BOUNDARY_PREFIXES.some(prefix => directivePrefixMatches(parts, index, prefix)) &&
        !prefixedActionAt(parts, index, options) &&
        !actionMatchAt(parts, index, options) &&
        !resultativeLeadAt(parts, index, options)
      ) {
        end = index;
        break;
      }
      let nextPrefixed = prefixedActionAt(parts, index, options, false,
        key(parts[index - 1]) === "," && (negative || scopedWithout || activeWithout || localWithoutGovernor));
      if (nextPrefixed?.preposedModifier?.index === index && nextPrefixed.match &&
          relationHasGrammarFeature(resolveActionRelationSurface(key(parts[index - 1])), "activityFallback") &&
          actionActivityForm(parts, nextPrefixed.actionIndex, nextPrefixed.actionIndex + nextPrefixed.match.length,
            nextPrefixed.match.definition, options) === "nonfinite") {
        index = nextPrefixed.actionIndex + nextPrefixed.match.length - 1;
        continue;
      }
      if (nextPrefixed?.preposedModifier?.index === index &&
          nextPrefixed.preposedModifier.argument.conceptId === "immediacy" && index > argumentStart) {
        // A complete local medication referent already licenses its postposed
        // Time. A bare following procedure cannot take that selected daughter;
        // an overt directive/connector still starts its own frame.
        const nominalSource = sourceFor(parts, argumentStart, index, sourceText).trim();
        const nominal = resolveMedicationInstructionConcept(nominalSource, options) ??
          resolveMedicationInstructionConcept(canonicalTokenRange(parts, argumentStart, index), options);
        if (nominal?.role === AdviceArgumentRole.Object && nominal.localInstructionObject)
          nextPrefixed = undefined;
      }
      if (nextPrefixed && !actionCandidateBelongsToCurrentFrame(parts, nextPrefixed.actionIndex,
          argumentStart, startingMatch?.definition, sourceText, options)) {
        const previousKey = key(parts[index - 1]);
        end = ACTION_COORDINATION_CONNECTORS.has(previousKey) || previousKey === "," ||
          resolveActionRelationSurface(previousKey) ||
          resolveAdviceRelationSurface(previousKey) === AdviceRelation.Without ? index - 1 : index;
        followingActionStart = index;
        if (governedActivity && nextPrefixed.polarity !== AdvicePolarity.Negate && nextPrefixed.match &&
            definitionCanRepresentPrimaryAdministration(nextPrefixed.match.definition))
          followingAmountStart = nextPrefixed.actionIndex + nextPrefixed.match.length;
        break;
      }
      const nextActionMatch = actionMatchAt(parts, index, options);
      const nominalCandidate = nextActionMatch &&
        actionCandidateIsNominalComplement(parts, index, startingMatch?.definition, options, argumentStart);
      if (nominalCandidate) nominalComplementOwned = true;
      if (
        nextActionMatch && !nominalCandidate &&
        !(governedEventNominal && index < governedEventNominal.end) &&
        !actionCandidateIsDoseUnit(parts, index, options) &&
        !actionCandidateIsAnchoredSiteModifier(parts, index, options) &&
        !actionCandidateBelongsToCurrentFrame(parts, index, argumentStart, startingMatch?.definition, sourceText, options)
      ) {
        const previousKey = key(parts.slice(index - 1, index)[0]);
        end = ACTION_COORDINATION_CONNECTORS.has(previousKey) ||
          previousKey === "," || resolveActionRelationSurface(previousKey) ||
          resolveAdviceRelationSurface(previousKey) === AdviceRelation.Without
          ? index - 1 : index;
        followingActionStart = index;
        if (governedActivity && definitionCanRepresentPrimaryAdministration(nextActionMatch.definition))
          followingAmountStart = index + nextActionMatch.length;
        break;
      }
    }

    if (followingActionStart !== undefined && start === cursor + 1 &&
        preposedActionRelation(parts, cursor, followingActionStart, false, options)) {
      // A complete nominal can be selected by the following directive.
      // Unresolved preparation before a separate quantified administration
      // keeps its bounded instruction span for the existing procedural bridge.
      const separateDose = followingAmountStart !== undefined && governedEventNominal?.end !== end &&
        key(parts[followingActionStart - 1]) === "," &&
        explicitDoseLexicalEnd(parts, followingAmountStart, options) !== undefined;
      if (governedActivity && !separateDose || knownTemporalActivity(parts, start, end, sourceText, options)) {
        actionSearchStart = followingActionStart;
        continue;
      }
    }

    if (governedProcedure || governedActivity) {
      // A complete material complement may be followed by the medication's
      // explicit anatomical target. Preserve the preparation's own direct site;
      // a container or an unrecognized locative remains inside its constituent.
      let previousRelation = -1;
      for (let next = relationIndex(parts, argumentStart, end, options, true); next >= 0;
          next = relationIndex(parts, next + 1, end, options, true)) {
        const relation = actionArgumentRelation(key(parts[next]));
        const siteOnlyAnchor = !relation && SITE_ANCHORS.has(key(parts[next]));
        if (relationHasSemanticClass(relation, "locative") || siteOnlyAnchor) {
          // A registered procedural valence can select its material directly,
          // including a head whose lexical surface already incorporates WITH.
          // Its own selected anatomy remains a procedural target.
          const direct = previousRelation < 0 && next > argumentStart &&
              governedProcedure?.definition.argumentParser === "site-relation"
            ? argumentFromParts(parts, argumentStart, next, sourceText, undefined, options) : undefined;
          const material = previousRelation >= 0 &&
              relationHasGrammarFeature(actionArgumentRelation(key(parts[previousRelation])), "accompanimentComplement") ||
            direct && (direct.role === AdviceArgumentRole.Substance || direct.role === AdviceArgumentRole.Material ||
              direct.role === AdviceArgumentRole.Object);
          if (material) {
            const following = relationIndex(parts, next + 1, end, options, true);
            const targetEnd = following >= 0 ? following : end;
            const target = argumentFromParts(parts, next + 1, targetEnd, sourceText, undefined, options);
            // The selected nominal ends before its next relation. Coordination
            // and lexical site abbreviations retain their existing site owners.
            let nominalStart = next + 1;
            while (nominalStart < targetEnd && INSTRUCTION_NOMINAL_ARTICLES.has(key(parts[nominalStart]))) nominalStart++;
            const abbreviation = getPrimarySiteMeaningCandidate(parts[nominalStart]);
            const abbreviatedSite = abbreviation && codingFromSite(abbreviation.text +
              (nominalStart + 1 < targetEnd ? " " + sourceFor(parts, nominalStart + 1, targetEnd, sourceText) : ""), options);
            // A declared site-only anchor also selects uncoded anatomy. Generic
            // locatives still need anatomical proof to exclude material containers.
            if (target?.role === AdviceArgumentRole.Site || abbreviatedSite || siteOnlyAnchor && nominalStart < targetEnd) {
              end = next;
              break;
            }
          }
        }
        previousRelation = next;
      }
      if (governedActivity) {
        const activityEvent = governedEventNominal;
        if (activityEvent) {
          const doseStart = key(parts[activityEvent.end]) === "," ? activityEvent.end + 1 : activityEvent.end;
          // A complete registered event ends before its dose-only consequent.
          // Prefix probes still have no amount and cannot create an imperative.
          if (doseStart < end && explicitDoseLexicalEnd(parts, doseStart, options) !== undefined)
            end = activityEvent.end;
        }
        const nominal = argumentFromParts(parts, start, end, sourceText, undefined, options);
        const measurement = activityEvent?.activity && !activityEvent.hasEventPhase
          ? eventOffsetQuantityAt({ tokens: parts, options }, activityEvent.end) : undefined;
        // A complete registered Activity and trailing measure share the
        // selected timing owner. Unknown compounds stay opaque.
        if (nominal?.role === AdviceArgumentRole.Time || nominal?.role === AdviceArgumentRole.Activity ||
            timeArgumentFromParts(parts, start, end, sourceText, true, options) ||
            knownTemporalActivity(parts, start, end, sourceText, options) ||
            activityEvent?.end === end || measurement?.next === end ||
            durationArgumentAt(parts, start, end, sourceText, 0) ||
            parseMedicationDateListAt(sourceText, parts[start].sourceStart, options, true)) {
          cursor = end;
          continue;
        }
      }
      // A detached temporal preparation is not a new imperative. Its complete
      // existing valence still owns the site and material complements; retain
      // that bounded source as one opaque constituent instead of admitting a
      // later WITH fragment as an unrelated administration instruction.
      const sourceStart = parts[start - 1].sourceStart;
      const sourceEnd = parts[end - 1].sourceEnd;
      (opaqueSpans ??= []).push({
        start: baseOffset + sourceStart, end: baseOffset + sourceEnd,
        text: sourceText.slice(sourceStart, sourceEnd)
      });
      cursor = end;
      if (ACTION_SEQUENCE_MARKERS.has(key(parts[cursor]))) cursor += 1;
      if (cursor <= start) cursor = start + 1;
      continue;
    }

    const nominalComplement = !prefixed && nominalComplementOwned
      ? argumentFromParts(parts, argumentStart, end, sourceText, AdviceArgumentRole.Object, options) : undefined;
    // Complete registered nominals keep their selected meaning. An unknown
    // relational nominal cannot certify either a command or a split object.
    const opaqueNominal = nominalComplement && unresolvedObjectArgument(nominalComplement);
    // Select exact advice before generic argument decomposition. A registered
    // literal without a frame template owns its complete source; it cannot
    // certify an Object/Time split or one relation of an explicit alternative.
    const registeredSpan = !opaqueDirective && !opaqueNominal && !prefixed && argumentStart < end
      ? trimActionRange(sourceText, rangeFor(parts, start, end, baseOffset), baseOffset) : undefined;
    const registered = registeredSpan && startingMatch
      ? resolveRegisteredAdditionalInstruction(
          sourceText.slice(registeredSpan.start - baseOffset, registeredSpan.end - baseOffset),
          registeredSpan, startingMatch.definition) : undefined;
    const registeredLiteral = registered?.frames.length === 0;
    let frame = opaqueDirective || opaqueNominal || registeredLiteral ? undefined
      : registered?.frames.length === 1 && registered.frames[0].args.length
        ? { ...registered.frames[0], sequenceIndex }
        : buildActionFrame(parts, start, end, argumentStart, sourceText, baseOffset, sequenceIndex, options, prefixed,
            firstAdministrationTime, authoredBoundStart, interleaved ?? selectedElapsed, untilCadence);
    if (opaqueDirective || opaqueNominal || registeredLiteral) {
      const range = trimActionRange(sourceText, {
        start: baseOffset + parts[start].sourceStart, end: baseOffset + parts[end - 1].sourceEnd
      }, baseOffset);
      const span = { ...range, text: sourceText.slice(range.start - baseOffset, range.end - baseOffset) };
      (opaqueSpans ??= []).push(span);
      // The complete selected nominal has ended. Only an unproved directive
      // prefix can continue owning a following coordinated action.
      openOpaqueDirective = opaqueDirective && !opaqueRegimenBoundary ? span : undefined;
    }
    if (frame) {
      // A supplemental scalar without a written unit can still select a
      // prior dose unit through the ordinary continuation grammar.
      if (argumentStart + 2 === end && !negative && frame.predicate.semanticClass === "repeat" &&
          frame.args.length === 1 && frame.args[0].role === AdviceArgumentRole.Object &&
          POST_QUANTITY_MODIFIERS.has(key(parts[end - 1]))) {
        const value = doseNumberValue(parts[argumentStart]);
        if (value !== undefined) frame.args[0] = {
          role: AdviceArgumentRole.Amount, quantity: { value },
          span: rangeFor(parts, argumentStart, end, baseOffset),
          text: sourceFor(parts, argumentStart, end, sourceText)
        };
      }
      // A prohibited dose, medication object or site-directed administration
      // owns its adjacent cadence even when no quantity was specified.
      // Otherwise it can stand as a positive schedule or attach to a later
      // independent administration.
      if (end < parts.length && (frame.polarity === AdvicePolarity.Negate
          ? hasMeasuredAmount(frame) || frames.some(hasPositiveAmount) ||
            frame.predicate.semanticClass === "administration" && frame.args.some(arg => arg.role === AdviceArgumentRole.Site) ||
            startingMatch && definitionCanRepresentPrimaryAdministration(startingMatch.definition) &&
            medicationInstructionActionTypedWithholdingTarget(startingMatch.definition, frame.args, true) === true
          : frame.predicate.semanticClass === "follow-up" && frame.args.length < 2 ||
            frame.predicate.semanticClass === "communicate" && !hasMeasuredAmount(frame) &&
            !definitionCanRepresentPrimaryAdministration(startingMatch?.definition) ||
            frame.args.length === 1 && (frame.predicate.semanticClass === "repeat" ||
            isCareStep(frame, startingMatch?.definition) ||
            frame.predicate.semanticClass === "measure" || frame.predicate.semanticClass === "observe"))) {
        end = attachProcedureCadence(frame, parts, argumentStart, end, sourceText, baseOffset, options);
      }
      const timing = reference?.timing;
      if (timing && frame.span.start === reference?.start &&
          timing.start - baseOffset === parts[end]?.sourceStart) {
        const clockTiming = reference.clockTiming;
        const referenceEnd = clockTiming?.endIndex ??
          partIndexAfterAbsoluteSourceEnd(parts, timing.end, baseOffset, end);
        if (referenceEnd !== undefined) {
          // The dose and authored timing are facts of the referenced
          // event. Only the procedure owns the executable regimen cadence.
          if (clockTiming) {
            for (const argument of clockTiming.arguments) pushArgument(frame.args, argument);
          } else pushArgument(frame.args, {
            role: AdviceArgumentRole.Time,
            text: sourceText.slice(timing.start - baseOffset, timing.end - baseOffset),
            span: timing
          });
          frame.span = { start: frame.span.start, end: timing.end };
          frame.sourceText = sourceText.slice(frame.span.start - baseOffset, timing.end - baseOffset);
          end = referenceEnd;
        }
      }
      if (openOpaqueDirective) {
        const local = withinActionDirectiveScope(parts, openOpaqueDirective.end, frame.span.start, baseOffset);
        const coordination = local ? actionListCoordination(parts, cursor, start, argumentStart, options) : "unknown";
        const independentlySelected = prefixed?.explicitDirective === true || (coordination === "unknown" || coordination === "conjunction") &&
          (frame.args.some(argument => argument.role === AdviceArgumentRole.Amount && argument.quantity) ||
            actionHasIndependentComplement(frame, startingMatch?.definition));
        if (local && !independentlySelected) {
          extendOpaqueDirective(openOpaqueDirective, parts, end, sourceText, baseOffset);
          if (opaqueRegimenBoundary) openOpaqueDirective = undefined;
          cursor = end;
          if (cursor <= start) cursor = start + 1;
          continue;
        }
        let boundary = start;
        while (boundary > cursor && (key(parts[boundary - 1]) === "," ||
            ACTION_COORDINATION_CONNECTORS.has(key(parts[boundary - 1])))) boundary--;
        extendOpaqueDirective(openOpaqueDirective, parts, boundary, sourceText, baseOffset);
        openOpaqueDirective = undefined;
      }
      // Under a negated head, "without [gerund]" is a condition of the
      // prohibition, NOT a new positive command to perform that gerund.
      // A local coordination extends that same Activity complement.
      // These arguments were selected locally, before coordinated construction
      // can copy a shared argument. A medication amount/nominal remains the
      // prohibited group's object; it does not prove an independent command.
      const independentComplement = continuesWithout && activityCoordination === "conjunction" &&
        actionHasIndependentComplement(frame, startingMatch?.definition);
      const activityForm = activityFormKind === "nonfinite" ||
        activityFormKind === "dual-use" && !independentComplement;
      const independentAfterWithout = continuesWithout && !activityForm;
      const coordinatedWithout = hasWithoutComplement && continuesWithout && activityForm;
      if (left && (scopedWithout && left.polarity === AdvicePolarity.Negate || coordinatedWithout) &&
          (!prefixed?.explicitDirective || scopedPrefix)) {
        const activityStart = coordinatedWithout ? previousWithout!.span!.start : frame.span.start;
        const activityText = sourceText.slice(activityStart - baseOffset, frame.span.end - baseOffset);
        const activity: AdviceArgument = {
          role: AdviceArgumentRole.Activity,
          relation: AdviceRelation.Without,
          text: activityText,
          // A bare predicate labels only a complete bare activity. Its own
          // arguments or coordinated daughters retain the whole authored meaning.
          normalized: coordinatedWithout || frame.args.length ? activityText : frame.predicate.lemma,
          span: { start: activityStart, end: frame.span.end }
        };
        const joined = {
          ...left,
          relation: left.relation ?? AdviceRelation.Without,
          args: coordinatedWithout
            ? left.args.map(arg => arg === previousWithout ? activity : arg)
            : [...left.args, activity],
          span: { ...left.span, end: frame.span.end },
          sourceText: sourceText.slice(left.span.start - baseOffset, frame.span.end - baseOffset)
        };
        frames[frames.length - 1] = joined;
        withoutComplementEnd = joined.span.end;
        cursor = end;
        if (ACTION_SEQUENCE_MARKERS.has(key(parts[cursor]))) cursor += 1;
        if (cursor <= start) cursor = start + 1;
        continue;
      }
      if (left && scopedWithout &&
          left.polarity !== AdvicePolarity.Negate && !prefixed?.explicitDirective) {
        // A positive action with a negated gerund complement supplies
        // explicit polarity to the subordinate action; the medication dose
        // and manner remain owned by the positive administration.
        const lead = complementLead;
        frame = {
          ...frame,
          force: AdviceForce.Warning,
          polarity: AdvicePolarity.Negate,
          polaritySource: "shared",
          span: { ...frame.span, start: baseOffset + lead.sourceStart },
          sourceText: sourceText.slice(lead.sourceStart, frame.span.end - baseOffset)
        };
      }
      let independentOpaqueCommand = false;
      if (left && !independentAfterWithout &&
          withinActionDirectiveScope(parts, left.span.end, frame.span.start, baseOffset) &&
          (connector.length || left.polarity === AdvicePolarity.Negate ||
            left.predicate.semanticClass === "avoidance")) {
        const warning = left.polarity === AdvicePolarity.Negate || left.predicate.semanticClass === "avoidance";
        const coordination = warning
          ? actionListCoordination(parts, cursor, start, argumentStart, options)
          : connector.length === 1
            ? coordinationConnectorKind(key(connector[0]))
            : "unknown";
        if (typeof coordination !== "string" && !prefixed && !pendingOpaque) {
          const firstFrame = sharedNegativeActionGroupStart(frames) ?? frames.length - 1;
          pendingOpaque = {
            firstFrame, start: frames[firstFrame].span.start,
            tailStart: baseOffset + coordination.opaqueTailStart
          };
        }
        independentOpaqueCommand = Boolean(pendingOpaque?.unresolvedLink &&
          left.predicate.semanticClass === "avoidance" && coordination === "conjunction" &&
          (frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity) ||
            actionHasIndependentComplement(frame, startingMatch?.definition)));
        const clinicalFollowUp = frame.predicate.semanticClass === "medical_advice" ||
          frame.predicate.semanticClass === "communicate" && actionHasIndependentComplement(frame, startingMatch?.definition);
        const withholdingDefinition = left.polarity === AdvicePolarity.Negate && coordination === "conjunction" &&
            clinicalFollowUp ? getMedicationInstructionAction(left.predicate.lemma, options) : undefined;
        const independentFollowUp = withholdingDefinition &&
          isMedicationWithholdingHeadCandidate(withholdingDefinition, true) &&
          (medicationInstructionActionTypedWithholdingTarget(withholdingDefinition, left.args, true) !== false ||
            left.args.some(argument => !argument.relation &&
              (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme) &&
              isMedicationDosageFormConcept(argument.conceptId)));
        // A complete clinical follow-up closes this selected administration
        // prohibition. Keep its full nominal for HPSG's target proof, including
        // unresolved qualifiers; adding advice cannot erase an otherwise valid
        // withholding frame and reverse its guard. Other opaque tails stay owned.
        // A selected non-temporal complement independently completes the
        // next action; this is no longer an unresolved bare continuation.
        if (pendingOpaque?.unresolvedLink && (independentFollowUp ||
            !independentOpaqueCommand && typeof coordination === "string" && coordination !== "unknown" &&
            frame.args.some(arg => actionComplementHasSelectedMeaning(arg)))) pendingOpaque = undefined;
        frame = composeCoordinatedActionDirective(
          frames, frame, typeof coordination === "string" ? coordination : "unknown",
          prefixed?.explicitDirective === true || startingMatch?.definition.semanticClass === "avoidance" || Boolean(independentFollowUp) || independentOpaqueCommand,
          prefixed?.preposedModifier
            ? rangeFor(parts, prefixed.preposedModifier.index, prefixed.preposedModifier.index + 1, baseOffset) : undefined
        );
      }
      // An unresolved direct-object tail supplies no connective or argument
      // proof for promoting the next bare action out of this prohibition.
      // A selected relation already owns its complete nominal complement.
      // Preserve an ungoverned warning tail instead of guessing its polarity.
      const followingAction = ACTION_COORDINATION_CONNECTORS.has(key(parts[end])) ? end + 1 : end;
      if (!pendingOpaque && followingAction < parts.length &&
          (frame.polarity === AdvicePolarity.Negate || frame.predicate.semanticClass === "avoidance") &&
          frame.args.some(argument => !argument.relation && unresolvedObjectArgument(argument)) &&
          // A complete selected dose-slot nominal has source proof even when
          // its authored surface has no independent concept coding.
          !boundedWithholdingObject(parts, argumentStart, end, frame, startingMatch?.definition, sourceText, options) &&
          !prefixedActionAt(parts, followingAction, options) && actionMatchAt(parts, followingAction, options) &&
          withinActionDirectiveScope(parts, frame.span.end, baseOffset + parts[followingAction].sourceStart, baseOffset)) {
        const firstFrame = prefixed ? frames.length : sharedNegativeActionGroupStart(frames) ?? frames.length;
        pendingOpaque = { firstFrame, start: frames[firstFrame]?.span.start ?? frame.span.start,
          tailStart: baseOffset + parts[followingAction].sourceStart, unresolvedLink: true };
      }
      const preposed = preposedActionRelation(parts, cursor, start,
        isMedicationWithholdingHeadCandidate(startingMatch?.definition, frame.polarity === AdvicePolarity.Negate), options);
      if (preposed) {
        attachPreposedActionRelation(frame, preposed, parts, sourceText, baseOffset, options);
      }
      // Nonvolitional event predicates can have a prohibitive directive sense.
      // Apply the lexical license after shared negation has composed, so a
      // positive antecedent predicate is not emitted as a commanded action.
      const requiredPolarity = startingMatch?.definition.argumentParserConfig?.requiredDirectivePolarity;
      if (!requiredPolarity || (frame.polarity ?? AdvicePolarity.Affirm) === requiredPolarity) {
        const defaultValence = !startingMatch?.definition.argumentParser ||
          startingMatch.definition.argumentParser === "default";
        const unresolvedLocative = defaultValence && startingMatch?.definition.procedural &&
          !frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity)
          ? frame.args.find(arg => unresolvedObjectArgument(arg) &&
            relationHasSemanticClass(arg.relation, "locative")) : undefined;
        const unprovedNominal = unresolvedLocative && (frame.polarity === AdvicePolarity.Negate ||
          startingMatch?.definition.semanticClass !== "administration_pattern" &&
          frame.args.some(argument => argument !== unresolvedLocative && !argument.relation &&
            argument.role !== AdviceArgumentRole.Time && argument.role !== AdviceArgumentRole.Duration &&
            argument.role !== AdviceArgumentRole.Manner));
        if (!pendingOpaque && unprovedNominal && unresolvedLocative.span) {
          // An unproved qualifier of an existing nominal remains opaque.
          // A positive action's direct locative Object keeps its governor,
          // without inventing a Site; declared adjustment heads keep their
          // independently selected clinical constituents. Negative groups
          // retain the existing whole-directive ownership.
          const firstFrame = frame.polaritySource === "shared"
            ? sharedNegativeActionGroupStart(frames) ?? frames.length : frames.length;
          pendingOpaque = { firstFrame, start: frames[firstFrame]?.span.start ?? frame.span.start,
            tailStart: unresolvedLocative.span.start };
        }
        frames.push(frame);
        if (interleaved && frame.args.indexOf(interleaved.duration) >= 0) {
          const { cadence, clockAlternatives, temporalAdjuncts } = interleaved;
          if (clockAlternatives && temporalAdjuncts && frame.args.indexOf(temporalAdjuncts[0]) >= 0)
            cadence.clockAlternatives = clockAlternatives;
          (interleavedCadences ??= new Map()).set(frame, cadence);
        }
        sequenceIndex += 1;
        withoutComplementEnd = scopedWithout || continuesWithout && activityForm ? frame.span.end : undefined;
        if (pendingOpaque && frame.span.end > pendingOpaque.tailStart) {
          // The selected opaque tail needs its own complete nominal proof.
          // A contained material concept identifies only that nominal's head;
          // it cannot certify an unrecognized coordinated action or qualifier.
          // A selected administration Amount remains independently owned.
          const ownsAmount = frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity);
          const tailText = trimSemanticText(sourceText.slice(pendingOpaque.tailStart - baseOffset, frame.span.end - baseOffset));
          const nominalTail = !ownsAmount
            ? internalArgument(tailText, tailText, options) ??
              resolveAdviceNominalArgument(normalizeActionSurface(tailText), tailText) : undefined;
          if (pendingOpaque.unresolvedLink || !ownsAmount && !nominalTail) {
            // A typed action stops before its conditional daughter. The opaque
            // group instead retains that whole already-bounded constituent;
            // its unresolved qualifier cannot attach to the standing dose.
            const opaqueRange = trimActionRange(sourceText, {
              start: pendingOpaque.start,
              end: (independentAfterWithout || independentOpaqueCommand) && left ? left.span.end : baseOffset + parts[end - 1].sourceEnd
            }, baseOffset);
            (opaqueSpans ??= []).push({
              start: opaqueRange.start, end: opaqueRange.end,
              text: sourceText.slice(opaqueRange.start - baseOffset, opaqueRange.end - baseOffset)
            });
            frames.length = pendingOpaque.firstFrame;
            // The selected finite command closes the unresolved subordinate
            // group; its own positive meaning is not part of that retained tail.
            if (independentAfterWithout || independentOpaqueCommand) frames.push(frame);
            sequenceIndex = frames.length;
          }
          pendingOpaque = undefined;
        }
      }
    }
    cursor = end;
    if (ACTION_SEQUENCE_MARKERS.has(key(parts.slice(cursor, cursor + 1)[0]))) cursor += 1;
    if (cursor <= start) cursor = start + 1;
  }

  // All source ownership and opaque boundaries have been selected. Retain a
  // proved registered reference's wording without changing its authored object
  // or the output frame identity used by interleaved cadence evidence.
  let relativeClocks: InstructionActionProgram["relativeClocks"];
  const hasRelativeLead = frames.length && parts.some(part => {
    const relation = actionArgumentRelation(key(part));
    return relation === AdviceRelation.Before || relation === AdviceRelation.After;
  });
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (hasRelativeLead && !interleavedCadences?.has(frame) &&
        (frame.args.some(arg => arg.role === AdviceArgumentRole.Amount && arg.quantity) ||
         frame.polarity !== AdvicePolarity.Negate && !frame.modality &&
         definitionCanRepresentPrimaryAdministration(getMedicationInstructionAction(frame.predicate.lemma, options)))) {
      const clock = selectRelativeClock(frame, frames[i - 1], parts, sourceText, baseOffset, options);
      if (clock) (relativeClocks ??= new Map()).set(frame, clock);
    }
    const args = boundAdviceMaterialReferenceArguments(frame, frames, options?.locale);
    if (args) frame.args = args;
    // "at 22:00 only from the second week": the schedule owns the phase onset,
    // so the clock argument ends at the clock and the onset is not repeated.
    if (frame.args.some(arg => arg.role === AdviceArgumentRole.Time))
      for (let index = 1; index < parts.length; index++) {
        const onset = treatmentRelativePeriodStartAt(parts, index);
        if (!onset) continue;
        const tail = sourceText.slice(parts[index].sourceStart, parts[onset.tokenEnd - 1].sourceEnd).toLowerCase();
        frame.args = frame.args.map(arg => {
          if (arg.role !== AdviceArgumentRole.Time || !arg.text?.toLowerCase().endsWith(tail)) return arg;
          const text = trimSemanticText(arg.text.slice(0, arg.text.length - tail.length));
          return text ? { ...arg, text, ...(arg.normalized !== undefined ? { normalized: text.toLowerCase() } : {}),
            ...(arg.span ? { span: { start: arg.span.start, end: arg.span.start + text.length } } : {}) } : arg;
        });
        break;
      }
    // "may repeat in 2 hours, max 2 in 24 hours": the repeat object keeps the
    // limit's window, so no label prints the count without its period.
    const object = frame.predicate.semanticClass === "repeat"
      ? frame.args.find(arg => arg.role === AdviceArgumentRole.Object) : undefined;
    // Only an unowned tail: a later amount or delay argument already keeps it.
    if (object?.span && !frame.args.some(arg => arg.span && arg.span.end > object.span!.end) && /\d/u.test(sourceText.slice(object.span.end - baseOffset, frame.span.end - baseOffset))) {
      const text = trimSemanticText(sourceText.slice(object.span.start - baseOffset, frame.span.end - baseOffset));
      frame.args = frame.args.map(arg => arg !== object ? arg : { ...arg, text,
        ...(arg.normalized !== undefined ? { normalized: text.toLowerCase() } : {}),
        span: { start: object.span!.start, end: frame.span.end } });
    }
  }
  return { frames, opaqueSpans, interleavedCadences, relativeClocks };
}

export function parseInstructionActions(
  sourceText: string,
  baseOffset = 0,
  options?: ParseOptions
): AdviceFrame[] {
  return parseInstructionActionProgram(sourceText, baseOffset, options).frames;
}

export function definitionCanRepresentPrimaryAdministration(
  definition: ActionDefinition | undefined
): boolean {
  return Boolean(definition && (!definition.procedural || definition.primaryAdministrationHead));
}
