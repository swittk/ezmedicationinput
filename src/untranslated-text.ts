import type { MultilingualDosageInput } from "./combine-multilingual-dosages";
import { importCanonicalCourse } from "./adapters/canonical-course";
import type { CanonicalAdministration, CanonicalBoundary, CanonicalConcept, CanonicalCourse, CanonicalDoseLimit, CanonicalSafety, CanonicalExpression, CanonicalMeasure } from "./canonical/course";
import { primaryAdministrationAmount, standardAmountRoleCode } from "./canonical/course";
import { boundaryContextCoding, boundaryEventWording, codedEventDescription, sourceOnlyAdministrationText, courseTimeUnitWording, hasSeparateMemberDirections, soleAdviceWording, previewNeedsAuthoredHeader, amountRoleCodingApplies, suppliedAmountRoleWording, independentAmountRoleText, independentTimingDisplay, stockTimingConcept, nativeDoseEndpointLabel } from "./canonical/format-course";
import { clauseForAdministration, doseRangeNeedsEndpointPreview } from "./canonical/compile";
import { formatNativeCanonicalClause, measureUnitTranslation, registeredMethodManner, methodDisplayWording, methodTextWording, selectedCycleDayOneWording, selectedCycleQualifierWording } from "./format";
import { localizedTemporalInstruction, getInstructionActionLocaleAdapter, instructionArgumentNeedsAuthoredDirections, selectedInstructionTranslation, retainedTimeArgumentWording, qualifiedPointSource, completeTimeArgumentWordingCovered, localizedMedicationMeasurementName, realizeMedicationMeasurement, usesStockMeasurementComparison, retainedMedicationMeasurementWording } from "./instruction-action-locale-adapter";
import { selectPreferredSiteCoding } from "./body-site-spatial";
import { bodySitePlacement, qualifiedBodySiteDisplay, resolveBodySiteSpatialTargetText, resolveBodySiteTargetText } from "./body-site-target";
import { adviceUsesStockWording } from "./canonical/dosage-agreement";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, measurementTextTranslation } from "./instruction-graph-fhir";
import { coversClockWindows, inheritedFrameTimeRelation, instructionSourceRange, patientInstructionRanges } from "./instruction-graph-ownership";
import { additionalInstructionFallbackText, registeredSubstanceWording, selectAdditionalInstructionCoding, findAdditionalInstructionDefinitionByCoding, isStockAdditionalInstructionWording } from "./advice";
import { isRegisteredMeasurementUnitSymbol } from "./advice-locale-adapter";
import { firstTranslationContent, getPrimitiveLanguage, getPrimitiveTranslation, getPrimitiveTranslations, siteReferenceWording } from "./fhir-translations";
import { inferMedicationLocale } from "./locale-detection";
import { baseLanguageTag, localizedConfig, localizedValue, normalizeLocaleTag } from "./localization";
import { isEnglishMetricUnitName, DEFAULT_BODY_SITE_SNOMED, DEFAULT_ROUTE_SYNONYMS, normalizeBodySiteKey, routeCodeFromCodings, routeDisplayForFormat, routeWordingCode, routeCodingForDisplay, retainedRouteQualification, routePrimitiveQualification, stockRouteLabel, getStandardDoseUnitCoding, HOUSEHOLD_VOLUME_UNITS, isMetricDoseUnitAbbreviation } from "./maps";
import { getBodySiteText } from "./body-site-lookup";
import { realizeBodySiteRestriction } from "./body-site-grammar";
import { getMedicationInstructionAction, resolveMedicationInstructionAction, resolveMedicationInstructionActionForMethod, selectMedicationInstructionMethodCoding } from "./instruction-action-terminology";
import { getMedicationInstructionConcept, resolveMedicationInstructionConcept, instructionConceptDefinitionForWording, codingDisplayCoversWording } from "./instruction-concept-terminology";
import { defaultSymptomDefinitionByCoding, readDefaultSymptomDefinition } from "./symptom-terminology";
import { prnReasonCodingCoversText, requestedPrnReasonTranslation, selectedPrnReasonTranslation, getPrnReasonTextFallbackI18n, resolveCompletePrnWording, resolveWholePrnSymptom, resolveLocatedPrnWording, resolveMedicationConditionFinding, retainedStateQualifier } from "./prn";
import { codingSystemWithSnomedDefault } from "./snomed";
import { normalizeLoosePhraseKey } from "./utils/text";
import { composedReasonWording, composedStateWording, translateFindingPredicate, translatedConditionTime, translatedNeed } from "./condition-predicate";
import { reconstructAdditionalInstructionThai, communicationCadence, hasNativeRouteWording, resolveCourseLanguage, resolveSigLocalization, selectedDoseUnitLabels } from "./i18n";
import { getDoseUnitKind, getQuantityDurationUnit, normalizeUnit, registeredUnitSymbol } from "./unit-lexicon";
import { englishDoseUnitPlural } from "./locales/clause/en";
import { isPreviewTimingCoding, preferredPreviewTimingCoding } from "./timing-summary";
import { getAdviceRelationSurfaceForms, getBodySiteRelationRealization, relationHasGrammarFeature, relationHasSemanticClass, resolveActionRelationSurface } from "./relation-terminology";
import { INSTRUCTION_QUANTITY_UNIT_LABELS } from "./hpsg/lexical-classes";
import { registeredNominalLabel } from "./locale-realization";
import { retainsActionSource, coordinatedNominalLabel, translatedActivityWindow, canonicalWithholdingOccurrence, withholdingFrameWordingCovered, coordinatedVerbLabel, translatedConditionEdge, conditionGuardCoverage, instructionConditionHasMeasurement, instructionGraphAdministrationTechnique, selectedInlineConditionTranslation, selectedCompoundConditionWording, compoundWordingTranslation, instructionConditionRetainsAuthoredQualifier, instructionFrameRetainsAuthoredCondition, createInstructionGraphAdviceWordingChecker, codedInstructionConditionDefinition, sharedConditionDisplay, conditionDisplayTranslation, measurementConditionWordingCovered, translatedMeasurementCoversComparison, selectedConditionCoversMeasurementSource, measuredConditionActivityAnchor, translatedArgumentConcept, translatedArgument, opaqueSpansCover } from "./instruction-graph";
import type {
  AdviceArgument, AdviceFrame, CanonicalInstructionCondition, CanonicalInstructionGraph,
  FhirCoding, FhirCodeableConcept, FhirR6PrimitiveElement, MedicationCondition, CanonicalPrnReasonExpr, BodySiteSpatialRelation, SymptomDefinition, CanonicalEvidence,
  CanonicalAdditionalInstructionExpr, CanonicalSourceSpan
} from "./types";

type Wording = CanonicalConcept & { _text?: FhirR6PrimitiveElement; i18n?: Record<string, string> };
type Kind = "advice" | "prn" | "method" | "site" | "route" | "concept" | "activity";

function compatibleLocale(source: string | undefined, target: string): boolean {
  if (!source) return false;
  const normalized = normalizeLocaleTag(source);
  return Boolean(normalized && (normalized === target || target.startsWith(normalized + "-") ||
    normalized.startsWith(target + "-")));
}

function suppliedTranslation(locale: string, element?: FhirR6PrimitiveElement,
  i18n?: Record<string, string>, sourceLocale?: string): boolean {
  if (!element) return compatibleLocale(sourceLocale, locale) || !!(i18n && localizedValue(i18n, locale));
  return compatibleLocale(getPrimitiveLanguage(element) ?? sourceLocale, locale) ||
    Boolean(getPrimitiveTranslation(element, locale)?.trim() || localizedValue(i18n, locale));
}

function registeredTranslation(locale: string, i18n?: Record<string, string>): boolean {
  // The terminology's default labels are English; arbitrary authored text has no default language.
  return baseLanguageTag(locale) === "en" || localizedValue(i18n, locale) !== undefined;
}

function untranslatedWording(value: Wording | undefined, locale: string, kind: Kind = "concept",
  i18n?: Record<string, string>, sourceLocale?: string, selectedCoding?: FhirCoding): boolean {
  if (!value) return false;
  if (kind === "method" && (value._text || selectedCoding?._display)) {
    const selected = methodTextWording({ text: value.text, _text: value._text, coding: selectedCoding }, locale);
    if (selected) return !!selected.retained &&
      (selected.text !== value.text?.trim() || !compatibleLocale(getPrimitiveLanguage(value._text) ?? sourceLocale, locale));
  }
  const text = value.text?.trim();
  if (suppliedTranslation(locale, value._text, i18n ?? value.i18n, text ? sourceLocale : undefined)) {
    if (kind === "advice") {
      const coding = selectAdditionalInstructionCoding(value.coding) as FhirCoding | undefined;
      const supplied = additionalInstructionFallbackText(value, coding);
      const labels = getPrimitiveTranslations(value._text, i18n ?? value.i18n);
      const wording = localizedTemporalInstruction({ text: supplied, coding, i18n: labels }, locale);
      // An independent instruction may retain its full source even when
      // the selected Time head has a compatible translation.
      if (wording?.placement === "independent" && wording.text === (supplied ?? coding?.display) &&
          wording.text !== localizedValue(labels, locale) &&
          !compatibleLocale(getPrimitiveLanguage(supplied ? value._text : coding?._display) ?? sourceLocale, locale))
        return true;
    }
    if (kind === "site") {
      const site: FhirCoding | undefined = selectedCoding ?? selectPreferredSiteCoding(value);
      return text !== site?.display?.trim() && !!bodySitePlacement(site) &&
        !suppliedTranslation(locale, site?._display, site?.i18n);
    }
    if (kind !== "route") return false;
    const label = routeDisplayForFormat(value, routeCodeFromCodings(value.coding), locale, hasNativeRouteWording);
    if (!label || typeof label === "string" && (label !== value.text ||
        label === getPrimitiveTranslation(value._text, locale) || compatibleLocale(getPrimitiveLanguage(value._text) ?? sourceLocale, locale)))
      return false;
  }
  const coding = (selectedCoding ?? (kind === "advice" ? selectAdditionalInstructionCoding(value.coding)
    : kind === "site" ? selectPreferredSiteCoding(value)
    : kind === "method" ? selectMedicationInstructionMethodCoding(value.coding)
    : kind === "route" ? routeCodingForDisplay(value.coding, locale, routeCodeFromCodings(value.coding)) : undefined) ?? value.coding?.[0]) as FhirCoding | undefined;
  const system = codingSystemWithSnomedDefault(coding);
  let definition: { i18n?: Record<string, string> } | undefined;
  let complete = false;
  let prnWhole: Readonly<SymptomDefinition> | null | undefined;
  if (kind === "advice") {
    const adviceRow = coding && value.coding ? { ...value, coding: [coding] } : value;
    complete = adviceUsesStockWording(!text && coding?.display ? { ...adviceRow, text: coding.display } : adviceRow);
    const stock = coding?.code && system ? findAdditionalInstructionDefinitionByCoding(system, coding.code) : undefined;
    definition = stock;
    // The preview keeps a qualified concept translation over stock wording.
    const labels = !text && stock ? getPrimitiveTranslations(value._text, i18n ?? value.i18n) : undefined;
    const kept = labels && selectedInstructionTranslation({ i18n: labels, coding } as CanonicalAdditionalInstructionExpr, locale, stock);
    if (kept) for (const language in labels) if (labels[language]?.trim() === kept)
      return !compatibleLocale(language, locale);
  } else if (kind === "prn") {
    prnWhole = resolveWholePrnSymptom(text || coding?.display?.trim(), readDefaultSymptomDefinition) ?? null;
    const wording = resolveCompletePrnWording({ text, coding }, prnWhole);
    definition = wording?.symptom ?? (coding?.code && system ? defaultSymptomDefinitionByCoding(system, coding.code) : undefined);
    complete = Boolean(wording && (!wording.site ||
      registeredTranslation(locale, wording.site.definition?.i18n ?? wording.site.coding?.i18n))) ||
      Boolean(!text && !coding?.display?.trim() && definition);
  } else if (kind === "method") {
    const method = resolveMedicationInstructionActionForMethod({ text, coding });
    const manner = method ? undefined : registeredMethodManner({ text, coding });
    definition = method ?? manner;
    if (!text || text === coding?.display) {
      const display = methodDisplayWording(coding, locale);
      if (!coding?.display) { if (display) return Boolean(display.retained); }
      // A translated verb that the preview rejects leaves the technique in its source language.
      else if (display?.keptSource)
        return !compatibleLocale(getPrimitiveLanguage(coding._display) ?? sourceLocale, locale);
      else if (display?.retained && !method)
        return !compatibleLocale(getPrimitiveLanguage(coding._display) ?? sourceLocale, locale);
    }
    complete = Boolean(method || manner && isStockAdditionalInstructionWording(text ?? coding?.display, manner));
  } else if (kind === "route") {
    const label = text ?? coding?.display?.trim();
    const key = label?.trim().replace(/\s+/gu, " ").toLowerCase();
    const registered = key ? DEFAULT_ROUTE_SYNONYMS[key] : undefined;
    const codedRoute = routeCodeFromCodings(value.coding);
    const route = routeWordingCode(coding, getPrimitiveTranslation(value._text, locale), codedRoute ?? registered?.code, locale);
    const specific = routePrimitiveQualification(text, value._text, route, value.coding, locale);
    if (specific) return !specific.translated;
    // Check the complete selected route wording before the native-code exit.
    const retained = retainedRouteQualification(value.coding, route, locale, text, hasNativeRouteWording);
    if (retained) return !retained.translated && !compatibleLocale(getPrimitiveLanguage(retained.scalar), locale);
    complete = Boolean(route && (!label || stockRouteLabel(route, label)));
    if (complete && route && hasNativeRouteWording(locale, codedRoute, label)) return false;
  } else if (kind === "site") {
    const registered = text ? DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(text)] : undefined;
    const codedText = !text && coding?.code ? resolveBodySiteTargetText(value) : undefined;
    definition = registered ?? (codedText ? DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(codedText)] : undefined);
    const label = text || codedText;
    complete = Boolean(definition && !qualifiedBodySiteDisplay(coding, label));
    // A locale can supply its stock anatomy separately from the terminology.
    // An unchanged fallback cannot establish coverage for an authored label.
    if (complete && label && !registeredTranslation(locale, definition?.i18n)) {
      const native = getInstructionActionLocaleAdapter(locale).bodySiteTranslation?.(label)?.trim();
      if (native && native !== label) return false;
    }
  } else if (kind === "activity") {
    definition = instructionConceptDefinitionForWording(text, coding);
    complete = Boolean(definition);
  } else {
    const authored = text ? resolveMedicationInstructionConcept(text) : undefined;
    const coded = coding?.code ? getMedicationInstructionConcept(coding.code, coding.system) : undefined;
    definition = authored ?? coded;
    complete = Boolean(authored && (!coded || authored.code === coded.code) ||
      coded && (!text || text === coded.display));
    if (!definition && text) {
      definition = resolveWholePrnSymptom(text);
      complete = Boolean(definition);
    }
  }
  if (complete && registeredTranslation(locale, definition?.i18n)) return false;
  // The route chooser may keep an authored text ahead of its Coding, even
  // when the two source labels are equal. Both Coding exits need this proof.
  const displaySelected = kind !== "route" || !text ||
    routeDisplayForFormat(value, routeCodeFromCodings(value.coding), locale, hasNativeRouteWording) !== value.text;
  if (complete && displaySelected &&
      suppliedTranslation(locale, coding?._display, coding?.i18n) &&
        (kind !== "prn" || prnReasonCodingCoversText({ text, coding }, prnWhole))) return false;
  // A display translation belongs to the complete display, never to an added qualifier.
  if (displaySelected && (kind === "activity" ? codingDisplayCoversWording(text, coding) : !text || text === coding?.display) &&
      suppliedTranslation(locale, coding?._display, coding?.i18n)) return false;
  return Boolean(text || coding?.display?.trim() || kind === "route" && complete ||
    missingCompanionWording(value._text, locale) || missingCompanionWording(coding?._display, locale));
}

function registeredDoseUnitLabel(text: string,
  labels: Readonly<Record<string, { short: string; long: string }>> | undefined): boolean {
  for (const key in labels) {
    const label = labels[key];
    if (text === label.long.trim() || text === label.short.trim()) return true;
  }
  return false;
}

function untranslatedUnit(unit: string | undefined, locale: string,
  element?: FhirR6PrimitiveElement, primaryClause = false): boolean {
  const text = unit?.trim();
  if (!text) return Boolean(missingCompanionWording(element, locale));
  if (suppliedTranslation(locale, element)) return false;
  if (missingUnitQualification(element, locale)) return true;
  const normalized = normalizeUnit(text);
  const labels = selectedDoseUnitLabels(locale, primaryClause);
  const label = labels?.[text.toLowerCase()] ?? (normalized ? labels?.[normalized.toLowerCase()] : undefined);
  if (label?.long.trim() || label?.short.trim() || registeredDoseUnitLabel(text, labels)) return false;
  // Reuse the registered whole/factor lookup, retaining lexical qualifications
  // that physical UCUM coding alone cannot cover (for example "% BSA").
  if (getStandardDoseUnitCoding(text, (canonical, code, authoredLabel) => {
    const factorLabel = labels?.[canonical.toLowerCase()];
    // An unregistered compound label is retained whole. A normalized factor's
    // translation cannot cover a different authored word inside that label.
    if (authoredLabel !== text && authoredLabel !== factorLabel?.long &&
        authoredLabel !== factorLabel?.short && authoredLabel !== code &&
        authoredLabel.toLowerCase() !== canonical.toLowerCase())
      return isMetricDoseUnitAbbreviation(authoredLabel) ||
        baseLanguageTag(locale) === "en" && isEnglishMetricUnitName(authoredLabel);
    if (factorLabel?.long.trim() || factorLabel?.short.trim()) return true;
    if (baseLanguageTag(locale) === "en" && (authoredLabel === code ||
        authoredLabel.toLowerCase() === canonical.toLowerCase() ||
        isMetricDoseUnitAbbreviation(authoredLabel) ||
        isEnglishMetricUnitName(authoredLabel) ||
        englishDoseUnitPlural(authoredLabel.toLowerCase()) !== undefined)) return true;
    const kind = getDoseUnitKind(canonical);
    return canonical === code || (kind === "metric" || kind === "biologic_unit") &&
      !HOUSEHOLD_VOLUME_UNITS.some(household => household === canonical);
  })?.system === "http://unitsofmeasure.org") return false;
  // A primary English dose prints the registered symbol for a unit in another script.
  if (primaryClause && baseLanguageTag(locale) === "en" && registeredUnitSymbol(text)) return false;
  // The multilingual unit registry proves meaning, not the language of a retained alias.
  return !(baseLanguageTag(locale) === "en" && getDoseUnitKind(normalized ?? text) &&
    (normalized?.toLowerCase() === text.toLowerCase() || englishDoseUnitPlural(text.toLowerCase()) !== undefined));
}

/** A companion can say more than its unit ("hours during dialysis"). A stock
 * unit label cannot stand in for that wording in another language. */
function missingUnitQualification(element: FhirR6PrimitiveElement | undefined, locale: string): boolean {
  const supplied = element?.extension?.length ? missingCompanionWording(element, locale)?.trim() : undefined;
  return !!supplied && !getQuantityDurationUnit({ unit: supplied }) && !normalizeUnit(supplied) &&
    !registeredDoseUnitLabel(supplied, selectedDoseUnitLabels("en")) &&
    untranslatedVerbatimUnitLabel(supplied, locale);
}

function untranslatedVerbatimMeasure(measure: CanonicalMeasure | undefined, locale: string): boolean {
  const text = (measure?.unit ?? measure?.code)?.trim();
  const companion = (measure as (CanonicalMeasure & { _unit?: FhirR6PrimitiveElement }) | undefined)?._unit;
  if (suppliedTranslation(locale, companion)) return false;
  if (missingUnitQualification(companion, locale)) return true;
  // A unit code identifies the measure but cannot translate a supplied
  // qualification of the delivery or collection site.
  const companionFallback = !measure?.unit?.trim() ? missingCompanionWording(companion, locale)?.trim() : undefined;
  if (companionFallback && untranslatedVerbatimUnitLabel(companionFallback, locale)) return true;
  return !!text && untranslatedDurationEndpoint(measure, locale);
}

function untranslatedDoseEndpoint(measure: CanonicalMeasure | undefined, locale: string): boolean {
  const companion = (measure as (CanonicalMeasure & { _unit?: FhirR6PrimitiveElement }) | undefined)?._unit;
  if (!suppliedTranslation(locale, companion) && missingUnitQualification(companion, locale)) return true;
  return untranslatedVerbatimMeasure(measure, locale) &&
    !nativeDoseEndpointLabel(measure, resolveSigLocalization(locale));
}

function untranslatedVerbatimUnitLabel(text: string, locale: string): boolean {
  // Carrier and rate units are emitted verbatim. An available translation or a matching
  // physical code cannot cover different wording that remains in the output.
  const labels = selectedDoseUnitLabels(locale);
  if (registeredDoseUnitLabel(text, labels)) return false;
  // The existing temporal quantity owner recognizes English words and
  // abbreviations that are not dosage-unit aliases. A physical code alone
  // never covers a different retained foreign label.
  const timeLabels = resolveSigLocalization(locale)?.course?.timeUnitLabels;
  if (timeLabels) for (const unit in timeLabels) {
    if (!Object.prototype.hasOwnProperty.call(timeLabels, unit)) continue;
    const labels = timeLabels[unit];
    if (typeof labels === "string" ? text === labels : labels.indexOf(text) >= 0) return false;
  }
  const temporal = getQuantityDurationUnit({ unit: text });
  if (temporal && (text === temporal || baseLanguageTag(locale) === "en")) return false;
  // A registered whole infusion rate need not be a standalone UCUM dose.
  if (baseLanguageTag(locale) === "en" && getDoseUnitKind(text) === "infusion_rate") return false;
  const coded = getStandardDoseUnitCoding(text, (canonical, code, authoredLabel) => {
    if (authoredLabel === code) return true;
    if (baseLanguageTag(locale) === "en" && (
        authoredLabel.toLowerCase() === canonical.toLowerCase() ||
        isMetricDoseUnitAbbreviation(authoredLabel) ||
        isEnglishMetricUnitName(authoredLabel) ||
        englishDoseUnitPlural(authoredLabel.toLowerCase()) !== undefined)) return true;
    const kind = getDoseUnitKind(canonical);
    return (authoredLabel.toLowerCase() === canonical.toLowerCase() || isMetricDoseUnitAbbreviation(authoredLabel)) &&
      (kind === "metric" || kind === "biologic_unit") &&
      !HOUSEHOLD_VOLUME_UNITS.some(household => household === canonical);
  })?.system === "http://unitsofmeasure.org";
  if (coded) return false;
  // Apply the same wording proof to each retained rate factor, including
  // temporal aliases such as hr; no normalized label replaces its source.
  return !text.includes("/") || text.split("/").some(factor => untranslatedVerbatimUnitLabel(factor.trim(), locale));
}

/** Audit the verbatim endpoint after checking its whole-unit translation. */
function untranslatedDurationEndpoint(measure: CanonicalMeasure | undefined, locale: string): boolean {
  const label = measure?.unit ?? measure?.code;
  if (!label) return false;
  const unit = getQuantityDurationUnit(measure);
  if (unit) {
    if (label === unit) return false;
    const words = resolveCourseLanguage(locale);
    if (label === words.timeUnit(unit, measure?.value) ||
        label === words.timeUnit(unit, 1) || label === words.timeUnit(unit, 2)) return false;
  }
  const primitive = (measure as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement })._unit;
  if (compatibleLocale(getPrimitiveLanguage(primitive), locale)) return false;
  return untranslatedVerbatimUnitLabel(label.trim(), locale);
}

/** A recognized course unit is rendered through the period vocabulary.
 * Only the literal fallback needs an independent wording check. */
function untranslatedCourseUnit(measure: CanonicalMeasure | undefined, locale: string): boolean {
  if (measure?.value === undefined || getQuantityDurationUnit(measure)) return false;
  const label = (measure.unit ?? measure.code)?.trim();
  if (!label) return false;
  const primitive = (measure as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement })._unit;
  return !compatibleLocale(getPrimitiveLanguage(primitive), locale) && untranslatedVerbatimUnitLabel(label, locale);
}

function untranslatedMeasure(measure: CanonicalMeasure | undefined, locale: string, primaryClause = false): boolean {
  return Boolean(measure && untranslatedUnit(measure.unit, locale,
    (measure as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement })._unit, primaryClause));
}

/** A partial limit amount bypasses the dose vocabulary and prints its unit. */
function untranslatedLimitAmount(amount: CanonicalMeasure | undefined, locale: string): boolean {
  if (!amount || amount.value !== undefined && Number.isFinite(amount.value))
    return untranslatedMeasure(amount, locale);
  if (measureUnitTranslation(amount, locale)) return false;
  const primitive = (amount as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement })._unit;
  const unit = amount.unit?.trim() || firstTranslationContent(primitive);
  return Boolean(unit && untranslatedVerbatimUnitLabel(unit, locale));
}

function untranslatedInstructionQuantity(quantity: AdviceArgument["quantity"], locale: string): boolean {
  if (!quantity?.unit || quantity.value === undefined &&
      quantity.range?.low === undefined && quantity.range?.high === undefined) return false;
  // The graph renderer prints an alias ("milliliters") with its unit's label,
  // except in English, where the authored alias already reads as written.
  const labels = INSTRUCTION_QUANTITY_UNIT_LABELS.get(quantity.unit) ??
    (/^en\b/iu.test(locale) ? undefined : INSTRUCTION_QUANTITY_UNIT_LABELS.get(normalizeUnit(quantity.unit) ?? ""));
  if (labels && localizedConfig(labels.locales, locale) !== undefined) return false;
  if (getPrimitiveTranslation(quantity.fieldMetadata?.unit?._valueString, locale)) return false;
  return !compatibleLocale(getPrimitiveLanguage(quantity.fieldMetadata?.unit?._valueString), locale) &&
    untranslatedVerbatimUnitLabel(quantity.unit, locale);
}

function untranslatedArgument(
  argument: AdviceArgument, locale: string, sourceLocale?: string, timeRelation = argument.relation, conditionTiming = false
): boolean {
  if (compatibleLocale(sourceLocale, locale)) return false;
  for (const option of argument.clockAlternatives ?? []) {
    if (untranslatedInstructionQuantity(option.quantity, locale) ||
        option.and?.some(bound => untranslatedInstructionQuantity(bound.quantity, locale))) return true;
  }
  if (argument.quantity && (argument.quantity.value !== undefined ||
      argument.quantity.range?.low !== undefined || argument.quantity.range?.high !== undefined)) {
    // Amounts and measured companions print through the graph's unit keys.
    // A supplied unit translation still owns the companion's label.
    if (argument.role !== "time" && argument.role !== "duration" && argument.role !== "activity" &&
        argument.quantity.unit?.trim() &&
        !getPrimitiveTranslation(argument.quantity.fieldMetadata?.unit?._valueString, locale)
        ? untranslatedInstructionQuantity(argument.quantity, locale)
        : untranslatedUnit(argument.quantity.unit, locale, argument.quantity.fieldMetadata?.unit?._valueString))
      return true;
    if (conditionTiming) {
      const anchor = measuredConditionActivityAnchor(argument, locale);
      if (anchor) return anchor.retained;
    }
    if (instructionArgumentNeedsAuthoredDirections(argument, locale)) return true;
    if ((argument.role === "time" || argument.role === "activity") &&
        untranslatedWording({ text: retainedTimeArgumentWording(argument, locale,
          translatedArgument(argument, locale, timeRelation), timeRelation, localizedValue(argument.i18n, locale)) },
          locale, "concept", undefined, sourceLocale)) return true;
    const nominal = argument.normalized;
    const entity = argument.role === "destination" || argument.role === "substance" ||
      argument.role === "object" || argument.role === "theme" ||
      argument.role === "material" || argument.role === "container";
    const nominalUnit = nominal && normalizeUnit(nominal);
    if (entity && nominal && nominal !== argument.quantity.unit &&
        (!nominalUnit || nominalUnit !== normalizeUnit(argument.quantity.unit ?? "")) &&
        // The label words a measured Object or ranged Theme by its own text, not by the registered noun.
        (!registeredNominalLabel(nominal, locale) ||
          (argument.role === "object" || argument.role === "theme" || argument.role === "destination" || argument.role === "container") && translatedArgumentConcept(argument, locale) === nominal))
      return untranslatedWording({ text: nominal, coding: argument.coding ? [argument.coding] : argument.codings },
        locale, "concept", argument.i18n, sourceLocale);
    return false;
  }
  if (argument.role === "time") {
    const label = localizedValue(argument.i18n, locale) ??
      (conditionTiming ? translatedArgument(argument, locale, timeRelation) : undefined);
    const retained = label && qualifiedPointSource(argument, label, locale, timeRelation);
    if (retained) return untranslatedWording({ text: retained }, locale, "concept", undefined, sourceLocale);
  }
  if (suppliedTranslation(locale, undefined, argument.i18n)) return false;
  if (argument.span && argument.clockAlternatives?.length && resolveSigLocalization(locale) &&
      coversClockWindows(argument.text, argument.clockAlternatives, locale)) return false;
  if (argument.role !== "site" && registeredNominalLabel(argument.text, locale)) return false;
  if (completeTimeArgumentWordingCovered(argument, locale, timeRelation)) return false;
  const definition = argument.conceptId ? getMedicationInstructionConcept(argument.conceptId) : undefined;
  // Selected concept translations cover a whole registered nominal, not arbitrary qualified wording.
  if (definition && resolveMedicationInstructionConcept(argument.text)?.code === definition.code &&
      registeredTranslation(locale, definition.i18n)) return false;
  if (argument.role !== "site" && (
      (argument.role === "substance" || argument.role === "material" || argument.role === "destination") &&
        registeredSubstanceWording(argument.text, locale) ||
      coordinatedVerbLabel(argument.text, locale) || coordinatedNominalLabel(argument, locale))) return false;
  return untranslatedWording({ text: argument.text, coding: argument.coding ? [argument.coding] : argument.codings },
    locale, argument.role === "site" ? "site" : "concept", undefined, sourceLocale);
}

/** "Take with warm water" has no stored grammar. The label rebuilds it, so it is
 * translated when verb, relation and one registered substance are all it says. */
function companionAdviceIsWorded(text: string | undefined, locale: string): boolean {
  if (text && translatedActivityWindow(text, locale)) return true;
  const match = /^(\S+)\s+(\S+)\s+(.+?)[.]?$/u.exec(text?.trim() ?? "");
  return Boolean(match && resolveMedicationInstructionAction(match[1])?.i18n && baseLanguageTag(locale) === "th" &&
    relationHasSemanticClass(resolveActionRelationSurface(match[2]), "accompaniment") &&
    registeredSubstanceWording(match[3], locale) && reconstructAdditionalInstructionThai(text!));
}

function untranslatedCondition(
  condition: MedicationCondition | undefined, locale: string, sourceLocale?: string, selectedMeasurementName = false,
  checkRetainedWording = true
): boolean {
  if (!condition || compatibleLocale(sourceLocale, locale)) return false;
  switch (condition.kind) {
    case "not": return untranslatedCondition(condition.condition, locale, sourceLocale);
    case "all": case "any":
      return condition.conditions.some(item => untranslatedCondition(item, locale, sourceLocale));
    case "measurement": {
      if (!resolveSigLocalization(locale)) return true;
      if (!selectedMeasurementName && !localizedMedicationMeasurementName(condition.name, resolveCourseLanguage(locale))?.trim())
        return true;
      const unit = condition.unit?.trim();
      if (unit && !isRegisteredMeasurementUnitSymbol(unit)) {
        // A provider's own script proves the unit is already written in that
        // language. Latin wording stays under the registered-symbol check.
        const written = inferMedicationLocale(unit);
        if (!(written && !compatibleLocale(written, "en") && compatibleLocale(written, locale))) {
          // The measurement realizer retains this exact unit; dose-label translations
          // and aliases do not replace it. Only an unchanged registered symbol is neutral.
          const coding = getStandardDoseUnitCoding(unit);
          if (coding?.system !== "http://unitsofmeasure.org" || coding.code !== unit) return true;
        }
      }
      if (!checkRetainedWording) return false;
      const comparison = realizeMedicationMeasurement(condition, resolveCourseLanguage(locale));
      const retained = retainedMedicationMeasurementWording(condition, comparison);
      if (!retained) return false;
      const retainedLocale = inferMedicationLocale(retained);
      return !(retainedLocale && !compatibleLocale(retainedLocale, "en") && compatibleLocale(retainedLocale, locale));
    }
    case "state": {
      if (composedStateWording(condition, locale) !== undefined) return false;
      if (condition.wording) return untranslatedGraphCondition(condition.wording, locale, sourceLocale);
      const definition = condition.finding && resolveMedicationConditionFinding(condition.name, condition.finding);
      if (definition) return Boolean(retainedStateQualifier(condition.name, condition.text, condition.finding, definition, condition.expected)) ||
        !registeredTranslation(locale, definition.conditionI18n ?? definition.i18n);
      // An uncoded observation name is emitted unchanged. Available translations
      // of a recognized symptom do not translate that independent label.
      const wording = resolveWholePrnSymptom(condition.name);
      if (!wording) return Boolean(condition.name.trim());
      const name = normalizeLoosePhraseKey(condition.name);
      return name !== normalizeLoosePhraseKey(localizedValue(wording.conditionI18n, locale) ?? "") &&
        name !== normalizeLoosePhraseKey(localizedValue(wording.i18n, locale) ?? "") &&
        !(baseLanguageTag(locale) === "en" && name === normalizeLoosePhraseKey(wording.text ?? ""));
    }
    case "text": return Boolean(condition.text.trim()) && translatedConditionTime(condition.text, locale) === undefined &&
      translateFindingPredicate(condition.text, "en", locale) === undefined;
  }
}

function untranslatedGraphCondition(condition: CanonicalInstructionCondition, locale: string, sourceLocale?: string): boolean {
  if ("operator" in condition)
    return condition.operands.some(item => untranslatedGraphCondition(item, locale, sourceLocale));
  // A translated symptom label cannot translate an unavailable aspect realizer.
  if (!condition.measurement && !condition.quantity && condition.aspect === "worsens" &&
      !compatibleLocale(sourceLocale, locale) && !getInstructionActionLocaleAdapter(locale).renderConditionWorsening)
    return true;
  if (condition.measurement) {
    const supplied = suppliedTranslation(locale, undefined, condition.i18n, sourceLocale);
    if (supplied && measurementConditionWordingCovered(condition, locale)) return false;
    const translated = measurementTextTranslation(condition, locale);
    if (translated && translatedMeasurementCoversComparison(condition, locale, translated)) return false;
    const selectedName = Boolean(translated && usesStockMeasurementComparison(getInstructionActionLocaleAdapter(locale)));
    if (untranslatedCondition(condition.measurement, locale, sourceLocale, selectedName, false)) return true;
    if (translated || compatibleLocale(sourceLocale, locale)) return false;
    if (supplied && selectedConditionCoversMeasurementSource(condition) &&
        getInstructionActionLocaleAdapter(locale).renderConditionMeasurement) return false;
    const comparison = realizeMedicationMeasurement(condition.measurement, resolveCourseLanguage(locale));
    return retainedMedicationMeasurementWording(condition.measurement, comparison) !== undefined;
  }
  if (suppliedTranslation(locale, undefined, condition.i18n, sourceLocale)) return false;
  if (condition.quantity) return untranslatedArgument(condition, locale, sourceLocale);
  if (conditionDisplayTranslation(condition, locale)) return false;
  const definition = codedInstructionConditionDefinition(condition);
  const finiteForm = condition.aspect !== "worsens" && localizedValue(definition?.conditionI18n, locale);
  const body = sharedConditionDisplay(condition) ?? translatedArgumentConcept(condition, locale).trim();
  // Default terminology labels are English, but retained wording may be in
  // another language or contain an independently authored qualifier.
  const defaultEnglish = baseLanguageTag(locale) === "en" && definition &&
    normalizeLoosePhraseKey(body) === normalizeLoosePhraseKey(definition.text ?? definition.coding?.display ?? "");
  return !finiteForm && !defaultEnglish && Boolean(body);
}

function untranslatedFrame(
  frame: AdviceFrame, locale: string, sourceLocale?: string,
  graph?: CanonicalInstructionGraph, actionIndex?: number
): boolean {
  if (compatibleLocale(sourceLocale, locale)) return false;
  if (retainsActionSource(frame, locale)) return true;
  if (instructionFrameRetainsAuthoredCondition(frame, graph?.relations, actionIndex, graph?.sourceText, graph?.sourceLocale, locale)) return true;
  const predicate = frame.predicate;
  if (!suppliedTranslation(locale, undefined, predicate.i18n)) {
    const definition = getMedicationInstructionAction(predicate.lemma);
    if (!definition || !registeredTranslation(locale, definition.i18n)) return true;
  }
  for (const argument of frame.args) {
    if (communicationCadence(argument, locale) ||
        argument.role === "free" && !argument.relation && translatedNeed(argument.text, locale)) continue;
    if (untranslatedArgument(argument, locale, undefined,
        argument.role === "time" ? argument.relation ?? inheritedFrameTimeRelation(frame) : argument.relation)) return true;
  }
  return false;
}

function untranslatedDisplacementUnit(value: CanonicalMeasure | undefined, locale: string): boolean {
  return untranslatedCourseUnit(value, locale) && !measureUnitTranslation(value, locale) ||
    untranslatedPeriodQualifier(value, locale);
}

function untranslatedBoundary(
  boundary: CanonicalBoundary | undefined, locale: string, graph?: CanonicalInstructionGraph
): boolean {
  if (!boundary) return false;
  if (untranslatedDisplacementUnit(boundary.displacement, locale) ||
      untranslatedDisplacementUnit(boundary.displacementRange?.low, locale) ||
      untranslatedDisplacementUnit(boundary.displacementRange?.high, locale)) return true;
  const coding = boundaryContextCoding(boundary, locale);
  const { context: event, whole, separateReference } = boundaryEventWording(boundary, coding, locale);
  if (whole && boundary.displacement?.value === undefined && !boundary.displacementRange) {
    // A whole label can be the raw description of this occurrence. A
    // translation of just its event does not cover that description.
    return !suppliedTranslation(locale, boundary.provenance?._text as FhirR6PrimitiveElement | undefined) ||
      !!separateReference && !suppliedTranslation(locale,
        (boundary.contextReference as { _display?: FhirR6PrimitiveElement } | undefined)?._display);
  }
  if (!boundary.contextCode?.text && !coding?.display && !suppliedTranslation(locale, coding?._display, coding?.i18n) &&
      !suppliedTranslation(locale, undefined, boundary.contextCode?.i18n) &&
      boundary.contextCode?.coding?.some(candidate => missingCompanionWording((candidate as FhirCoding)._display, locale))) return true;
  const display = !boundary.contextCode?.text && coding?.display?.trim();
  const context = display && !instructionConceptDefinitionForWording(display, coding) &&
      !suppliedTranslation(locale, coding?._display, coding?.i18n)
    ? { ...boundary.contextCode, text: display } : boundary.contextCode;
  // An authored full Coding display can be registered without being an input alias.
  const registered = context?.text && instructionConceptDefinitionForWording(context.text.trim(), coding);
  if (!(registered && registeredTranslation(locale, registered.i18n)) &&
      !(codingDisplayCoversWording(context?.text?.trim(), coding) &&
        suppliedTranslation(locale, coding?._display, coding?.i18n)) &&
      untranslatedWording(context, locale, "concept", undefined, undefined, coding)) return true;
  const reference = boundary.contextReference as { display?: string; _display?: FhirR6PrimitiveElement } | undefined;
  if (reference) {
    // Without an offset, whole wording can stand alone. A selected
    // reference translation already supplies its own coverage.
    if (!event && (!whole || boundary.displacement?.value !== undefined || boundary.displacementRange) &&
        (reference.display?.trim() ? untranslatedWording({ text: reference.display, _text: reference._display }, locale)
          : missingCompanionWording(reference._display, locale))) return true;
  }
  const companion = boundary.provenance?._text as FhirR6PrimitiveElement | undefined;
  const description = boundary.description?.trim();
  // The selected event and offset were checked above. Only a separate
  // qualifier still needs coverage when the description restates them.
  if (description && !whole && boundary.anchor === "coded-event" &&
      !codedEventDescription(boundary, coding, locale)) return false;
  const descriptionLocale = description && graph && instructionSourceRange(graph, description)
    ? graph.sourceLocale : undefined;
  return description
    ? boundary.description !== boundary.contextCode?.text &&
        !suppliedTranslation(locale, companion, undefined, descriptionLocale)
    : Boolean(missingCompanionWording(companion, locale));
}

function untranslatedExpression(expression: CanonicalExpression | undefined, locale: string): boolean {
  const value = expression as (CanonicalExpression & { _description?: FhirR6PrimitiveElement }) | undefined;
  return value?.description?.trim() ? !suppliedTranslation(locale, value._description)
    : Boolean(missingCompanionWording(value?._description, locale));
}

function untranslatedPeriodQualifier(period: CanonicalMeasure | undefined, locale: string): boolean {
  const unit = (period as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement } | undefined)?._unit;
  if (!unit?.extension?.length || !period) return false;
  const code = getQuantityDurationUnit(period);
  if (!code) return false;
  // The rendered unit must cover the qualification, not only the same unit
  // identity. Use the renderer's compatible-unit selection for this audit.
  const stockLabel = (label: string, language: string): boolean => {
    if (getQuantityDurationUnit({ unit: label }) === code) return true;
    const labels = resolveSigLocalization(language)?.course?.timeUnitLabels?.[code];
    return typeof labels === "string" ? label === labels : (labels?.indexOf(label) ?? -1) >= 0;
  };
  // Only a compatible label supplies a temporal qualification, whether it
  // is the requested wording or the source of an untranslated obligation.
  const compatibleLabel = (label: string, language: string): boolean => {
    const labels = resolveSigLocalization(language)?.course?.timeUnitLabels?.[code];
    const candidates = typeof labels === "string" ? [labels] : labels ?? [code];
    return candidates.some(stock => courseTimeUnitWording(period, stock, language, label) !== undefined);
  };
  const selected = measureUnitTranslation(period, locale);
  if (selected && !stockLabel(selected, locale) && compatibleLabel(selected, locale)) return false;
  return !!firstTranslationContent(unit, (label, language) =>
    !stockLabel(label, language) && compatibleLabel(label, language));
}

function untranslatedLimits(limits: readonly CanonicalDoseLimit[] | undefined, locale: string): boolean {
  for (const limit of limits ?? []) {
    const metadata = limit.provenance as { _text?: FhirR6PrimitiveElement } | undefined;
    const periodUnit = limit.period?.value !== undefined && Number.isFinite(limit.period.value)
      ? getQuantityDurationUnit(limit.period) : undefined;
    const temporalWording = periodUnit && resolveCourseLanguage(locale).timeUnit(periodUnit, limit.period?.value);
    if (temporalWording && untranslatedPeriodQualifier(limit.period, locale)) return true;
    if (periodUnit && limit.period?.unit && !getQuantityDurationUnit({ unit: limit.period.unit }) &&
        !measureUnitTranslation(limit.period, locale) && limit.period.unit !== temporalWording &&
        untranslatedWording({ text: limit.period.unit,
          _text: (limit.period as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement })._unit }, locale)) return true;
    if ((limit.text?.trim() ? !suppliedTranslation(locale, metadata?._text)
          : missingCompanionWording(metadata?._text, locale)) ||
        untranslatedExpression(limit.expression, locale) || untranslatedLimitAmount(limit.amount, locale) ||
        !temporalWording && untranslatedMeasure(limit.period, locale)) return true;
  }
  return false;
}

/** A translation can be the only authored wording. A language tag or a
 * primitive id alone provides no text, and a different language is evidence
 * of a translation obligation only, never display content for this locale. */
function missingCompanionWording(
  element: FhirR6PrimitiveElement | undefined, locale: string, stockRole?: FhirCoding
): string | undefined {
  if (!element?.extension?.length || !stockRole && getPrimitiveTranslation(element, locale)) return undefined;
  return firstTranslationContent(element, stockRole
    ? (content, language) => Boolean(independentAmountRoleText(undefined, stockRole, content, resolveCourseLanguage(language)))
    : undefined);
}

function untranslatedSafety(safety: CanonicalSafety | undefined, raw: unknown, locale: string): boolean {
  if (!safety) return false;
  const companion = raw as { _ifExceeded?: FhirR6PrimitiveElement } | undefined;
  const missing = safety.ifExceeded?.trim() ? !suppliedTranslation(locale, companion?._ifExceeded)
    : Boolean(missingCompanionWording(companion?._ifExceeded, locale));
  return missing || untranslatedLimits(safety.limits, locale);
}

function untranslatedAmountRole(role: Wording | undefined, locale: string): boolean {
  if (!role) return false;
  const standard = role.coding?.find(standardAmountRoleCode);
  const words = resolveCourseLanguage(locale);
  const selected = suppliedAmountRoleWording(role, locale, words);
  if (selected !== undefined && (!standard || independentAmountRoleText(role, standard, selected, words))) return false;
  const text = role.text?.trim();
  // An independent qualification may live on a local Coding beside the standard role.
  for (const item of role.coding ?? []) {
    const coding = item as FhirCoding;
    if ((amountRoleCodingApplies(text, coding) ||
        standard !== undefined && amountRoleCodingApplies(text, standard)) &&
        missingCompanionWording(coding._display, locale, standard)) return true;
  }
  if (standard) {
    const scalar = independentAmountRoleText(role, standard, undefined, words);
    if (scalar) {
      const owner: FhirCoding | undefined = text ? undefined : role.coding?.find(item => item.display?.trim() === scalar);
      return !compatibleLocale(getPrimitiveLanguage(text ? role._text : owner?._display), locale);
    }
    return Boolean(missingCompanionWording(role._text, locale, standard));
  }
  return Boolean(!text && missingCompanionWording(role._text, locale)) ||
    untranslatedWording(role, locale, "concept", undefined, undefined, standard);
}

/** A separate reason does not inherit the language of unrelated directions.
 * Only its selected PRN source occurrence can borrow the graph's locale. */
function prnReasonSourceLocale(reason: CanonicalPrnReasonExpr, a: CanonicalAdministration): string | undefined {
  const syntax = a.syntax, graph = syntax?.instructionGraph;
  const range = graph && instructionSourceRange(graph, reason.text);
  if (!range || !syntax) return undefined;
  const covers = (entry: CanonicalEvidence) =>
    entry.spans.some(span => span.start <= range.start && range.end <= span.end);
  return syntax.prn?.evidence?.some(covers) ||
    syntax.evidence.some(entry => entry.lexicalCategory === "prn" && covers(entry))
    ? graph?.sourceLocale : undefined;
}

function untranslatedPrnReason(
  reason: CanonicalPrnReasonExpr, raw: Wording | undefined, locale: string, sourceLocale?: string
): boolean {
  const requested = requestedPrnReasonTranslation(reason, locale);
  const selected = selectedPrnReasonTranslation(reason, locale, requested);
  // A retained qualification from another locale takes precedence over a
  // stock noun. Only the selected whole label can cover that wording.
  if (selected && selected !== requested) return true;
  const i18n = requested !== undefined ? reason.i18n : getPrnReasonTextFallbackI18n(reason, locale) ?? reason.i18n;
  if (!reason.text?.trim() && !reason.coding?.display?.trim() &&
      !localizedValue(i18n, locale) && missingCompanionWording(raw?._text, locale)) return true;
  const composed = !selected && !localizedValue(i18n, locale) && baseLanguageTag(locale) === "th" &&
    !raw?._text && composedReasonWording(reason, locale);
  // A companion can replace a missing or generic scalar. When it does,
  // only the imported translations cover the selected qualification.
  if (!composed && untranslatedWording({ text: reason.text, coding: reason.coding ? [reason.coding] : undefined,
      _text: !reason.text || raw?.text === reason.text ? raw?._text : undefined }, locale, "prn", i18n, sourceLocale)) return true;
  const spatial = reason.spatialRelation;
  if (!spatial) return false;
  const wording = localizedValue(i18n, locale) ?? reason.text ?? reason.coding?.display;
  if (resolveLocatedPrnWording(reason, wording)?.coversSpatialRelation) return false;
  return untranslatedSpatialTarget(spatial, locale, sourceLocale);
}

function untranslatedSpatialTarget(
  spatial: BodySiteSpatialRelation, locale: string, sourceLocale?: string, graph?: CanonicalInstructionGraph
): boolean {
  const relationText = spatial.relationText?.trim();
  const relationFallback = (!relationText || !getBodySiteRelationRealization(relationText, locale))
    ? (spatial.sourceText?.trim() || relationText) : undefined;
  if (relationFallback) {
    const relationLocale = graph && instructionSourceRange(graph, relationFallback) ? graph.sourceLocale : sourceLocale;
    if (untranslatedWording({ text: relationFallback }, locale, "site", undefined, relationLocale)) return true;
  }
  const target = resolveBodySiteSpatialTargetText(spatial);
  if (graph && target && instructionSourceRange(graph, target)) sourceLocale = graph.sourceLocale;
  if (target === undefined) return resolveBodySiteSpatialTargetText(spatial, locale) === undefined &&
    Boolean(missingCompanionWording(spatial.targetTextSource?._valueString, locale) ||
      missingCompanionWording(spatial.targetConcept?._text, locale));
  // Use the same selected target and primitive precedence as the preview.
  // A symptom translation does not cover a separately appended location.
  const placementSource = spatial.targetText ?? spatial.targetConcept?.text;
  const retainedPlacement = placementSource && spatial.targetCoding
    ? qualifiedBodySiteDisplay(spatial.targetCoding, placementSource) : undefined;
  const translatedPlacement = retainedPlacement && spatial.targetCoding
    ? suppliedTranslation(locale, (spatial.targetCoding as FhirCoding)._display) : undefined;
  if (retainedPlacement && !translatedPlacement &&
      untranslatedWording({ text: retainedPlacement }, locale, "site", undefined, sourceLocale))
    return true;
  if (resolveBodySiteSpatialTargetText(spatial, locale) !== target ||
      target === spatial.targetText && suppliedTranslation(locale, spatial.targetTextSource?._valueString) ||
      target === spatial.targetConcept?.text && suppliedTranslation(locale, spatial.targetConcept._text)) return false;
  return untranslatedWording({ text: target,
    coding: spatial.targetCoding ? [spatial.targetCoding] : spatial.targetConcept?.coding },
    locale, "site", undefined, sourceLocale);
}

function untranslatedAdministration(a: CanonicalAdministration, locale: string): boolean {
  const syntax = a.syntax, graph = syntax?.instructionGraph;
  const sourceLocale = graph?.sourceLocale;
  const untranslatedPredicate = (condition?: MedicationCondition): boolean => {
    if (condition?.kind === "not") return untranslatedPredicate(condition.condition);
    if (condition?.kind === "all" || condition?.kind === "any") return condition.conditions.some(untranslatedPredicate);
    const owned = graph && condition && "text" in condition && condition.text && instructionSourceRange(graph, condition.text);
    return untranslatedCondition(condition, locale, owned ? sourceLocale : undefined);
  };
  // A ratio can carry the infusion material on its numerator without a separate volume.
  const carrierMaterial = a.carrierMaterial ?? syntax?.clinicalQuantity?.carrierMaterial?.text;
  const routeLocale = graph && a.route?.text && compatibleLocale(sourceLocale, locale) &&
    (instructionSourceRange(graph, a.route.text) ||
      instructionGraphAdministrationTechnique(syntax)?.route?.text === a.route.text) ? sourceLocale : undefined;
  let methodLocale: string | undefined;
  if (graph && a.method?.text && compatibleLocale(sourceLocale, locale)) {
    // A separate method can be authored in a different language from
    // the directions. Its own language metadata still takes precedence.
    methodLocale = instructionSourceRange(graph, a.method.text) ||
      instructionGraphAdministrationTechnique(syntax)?.method?.text === a.method.text
      ? sourceLocale : inferMedicationLocale(a.method.text);
  }
  const siteLocale = graph && a.target?.text && compatibleLocale(sourceLocale, locale) &&
    instructionSourceRange(graph, a.target.text) ? sourceLocale : undefined;
  if (untranslatedWording(a.route, locale, "route", undefined, routeLocale) ||
      untranslatedWording(a.method, locale, "method", undefined, methodLocale,
        selectMedicationInstructionMethodCoding(a.method?.coding) as FhirCoding | undefined) ||
      !(a.siteSpatialRelation?.sourceText && a.target?.text === a.siteSpatialRelation.sourceText) &&
        untranslatedWording(a.target, locale, "site", syntax?.site?.i18n, siteLocale) ||
      syntax?.site?.restrictions?.some(restriction => !realizeBodySiteRestriction(restriction, locale, true)) ||
      a.siteSpatialRelation && untranslatedSpatialTarget(a.siteSpatialRelation, locale, undefined, graph) ||
      carrierMaterial && untranslatedWording({ text: carrierMaterial }, locale, "concept", undefined,
        graph && instructionSourceRange(graph, carrierMaterial) ? sourceLocale : undefined) ||
      untranslatedVerbatimMeasure(a.carrierVolume, locale) ||
      untranslatedPredicate(a.predicate) ||
      untranslatedPredicate(a.calendarPredicate) ||
      untranslatedBoundary(a.phaseStart, locale, graph) || untranslatedBoundary(a.phaseEnd, locale, graph) ||
      untranslatedDisplacementUnit(a.phaseOrigin, locale) ||
      untranslatedSafety(a.safety, a.provenance?.data.safety ?? a.provenance?.retained?.safety, locale) || untranslatedLimits(a.limits, locale)) return true;

  const reference = a.siteReference as { display?: string; _display?: FhirR6PrimitiveElement } | undefined;
  if (reference?.display || reference?._display) {
    const siteCode = selectPreferredSiteCoding(a.target);
    const targetSuppliesWording = a.target?.text !== undefined ||
      Boolean(siteCode?.code && (getBodySiteText(siteCode) ?? siteCode.display) !== undefined) ||
      Boolean(a.target?.coding?.some(coding => coding.display));
    const referenceWording = siteReferenceWording(reference, locale);
    if (!targetSuppliesWording && (referenceWording
      ? untranslatedWording({ text: referenceWording, _text: reference._display }, locale, "site")
      : missingCompanionWording(reference._display, locale))) return true;
  }

  const memberText = a.provenance?.data._text as FhirR6PrimitiveElement | undefined;
  const sourceOnly = sourceOnlyAdministrationText(a);
  if ((sourceOnly || hasSeparateMemberDirections(a, graph)) && !soleAdviceWording(a) &&
      !suppliedTranslation(locale, memberText, undefined, !a.text?.trim() || !graph ||
        instructionSourceRange(graph, a.text) ? sourceLocale : inferMedicationLocale(a.text))) return true;
  // With no scalar summary, the primitive may be the only source of a
  // separate direction even beside a fully structured administration.
  if (!a.text?.trim() && missingCompanionWording(memberText, locale)) return true;

  const patient = a.patientInstruction;
  const patientElement = a.provenance?.data._patientInstruction as FhirR6PrimitiveElement | undefined;
  if (!patient?.trim() && patientElement && missingCompanionWording(patientElement, locale) &&
      !localizedValue(syntax?.patientInstructionI18n, locale)) return true;
  // The exporter can join non-contiguous patient fragments. Check their
  // selected actions below instead of treating the join as new free text.
  const whole = patient && graph?.sourceText === patient;
  const fragments = patient && graph && !whole ? patientInstructionRanges(graph, patient) : undefined;
  const fromSource = graph?.actions.length && (whole || fragments);
  const represented = fromSource && graph?.coverage?.complete;
  const patientTranslated = suppliedTranslation(locale, patientElement, syntax?.patientInstructionI18n,
    fromSource ? sourceLocale : undefined);
  const patientCovers = (text: string) => Boolean(patientTranslated && patient?.includes(text));
  // The label prints wording repeated from unparsed text only as that text, checked below.
  const printedAsFragment = graph?.opaqueSpans?.length && patient && (whole
    ? opaqueSpansCover(graph, { start: 0, end: patient.length })
    : fragments?.every(range => opaqueSpansCover(graph, range)));
  if (patient?.trim() && !patientTranslated && !represented && !printedAsFragment) return true;

  for (const leftover of syntax?.leftovers ?? [])
    if (leftover.text.trim() && !compatibleLocale(sourceLocale, locale) && !patientCovers(leftover.text) &&
        !(graph?.coverage?.complete && graph.actions.some(action =>
          action.span.start <= leftover.start && leftover.end <= action.span.end)) &&
        !graph?.relations?.some(edge => edge.condition && edge.span?.start === leftover.start &&
          edge.span.end === leftover.end && edge.text === leftover.text)) return true;

  const reasons = syntax?.prn?.reasons;
  const rawReasons = a.provenance?.data.asNeededFor as Wording[] | undefined;
  if (reasons?.length) {
    for (let i = 0; i < reasons.length; i++) {
      const reason = reasons[i];
      if (untranslatedPrnReason(reason, rawReasons?.[i], locale, prnReasonSourceLocale(reason, a))) return true;
    }
  } else if (syntax?.prn?.reason) {
    const reason = syntax.prn.reason;
    if (untranslatedPrnReason(reason, rawReasons?.[0], locale, prnReasonSourceLocale(reason, a))) return true;
  }

  let graphOwnsAdviceWording: ReturnType<typeof createInstructionGraphAdviceWordingChecker> | undefined;
  for (let i = 0; i < (a.additionalInstructions?.length ?? 0); i++) {
    const row = a.additionalInstructions![i], selected = syntax?.additionalInstructions?.[i];
    const adviceLocale = graph && row.text && compatibleLocale(sourceLocale, locale) &&
      instructionSourceRange(graph, row.text) ? sourceLocale : undefined;
    if (!untranslatedWording(row, locale, "advice", selected?.i18n, adviceLocale)) continue;
    if (graph && (graph.actions.length || graph.opaqueSpans?.length) && selected &&
      (graphOwnsAdviceWording ??= createInstructionGraphAdviceWordingChecker(graph, locale))(selected)) continue;
    // Only selected grammar/row-graph evidence licenses frames as whole wording.
    // A code's materialized stock template cannot erase an authored qualifier.
    if (selected?.frames?.length && (selected.evidence?.length ||
        !row.coding?.length && (row as FhirCodeableConcept).extension?.some(e => e.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL) &&
        selected.frames.length === 1 && selected.frames[0].sourceText &&
        (row.text === selected.frames[0].sourceText || row.text?.toLowerCase() ===
          selected.frames[0].predicate.lemma + " " + selected.frames[0].sourceText))) {
      for (const frame of selected.frames) if (untranslatedFrame(frame, locale, sourceLocale)) return true;
    } else if (row.coding?.length || !companionAdviceIsWorded(row.text, locale)) return true;
  }

  if (graph) {
    if (graph.opaqueSpans?.length) {
      // The label itself reports which unparsed text it printed untranslated.
      const sourceOpaque: CanonicalSourceSpan[] = [];
      formatNativeCanonicalClause(clauseForAdministration(a, { locale }), "long", resolveSigLocalization(locale), { locale, sourceOpaque });
      if (sourceOpaque.length) return true;
    }
    for (let index = 0; index < graph.actions.length; index++) {
      const frame = graph.actions[index];
      if (patientCovers(frame.sourceText) || !untranslatedFrame(frame, locale, sourceLocale, graph, index)) continue;
      // The label words this hold from the dose's own condition, not from the action.
      if (!canonicalWithholdingOccurrence(graph, index, clauseForAdministration(a, { locale })) ||
          !withholdingFrameWordingCovered(graph, frame)) return true;
    }
    for (const relation of graph.relations ?? []) {
      // A separately supplied Time is not proved by the patient wording.
      const timing = relation.conditionTiming;
      if (timing && untranslatedArgument(timing, locale,
          // A separately authored Time is not in the graph's language by default.
          timing.span || timing.text && instructionSourceRange(graph, timing.text) ? sourceLocale : undefined,
          timing.relation, true)) return true;
      if (relation.text && patientCovers(relation.text)) continue;
      const translatedGroup = selectedCompoundConditionWording(relation) &&
        compoundWordingTranslation(relation.condition, locale);
      if (translatedGroup && relation.condition && instructionConditionHasMeasurement(relation.condition)) {
        const coverage = conditionGuardCoverage(relation.condition, translatedGroup, locale, true, true);
        if ((!coverage.wording || !coverage.aspects) &&
            untranslatedGraphCondition(relation.condition, locale, sourceLocale)) return true;
      }
      if (!compatibleLocale(sourceLocale, locale) && translatedConditionEdge(relation, sourceLocale ?? "en", locale)) continue;
      if (!translatedGroup) {
        if (!compatibleLocale(sourceLocale, locale) &&
            instructionConditionRetainsAuthoredQualifier(relation, sourceLocale ?? "en") &&
            !selectedInlineConditionTranslation(relation, graph.actions[relation.toActionIndex], locale)) return true;
        if (relation.condition && untranslatedGraphCondition(relation.condition, locale, sourceLocale)) return true;
      }
      if (!relation.condition && relationHasGrammarFeature(relation.kind, "conditionScope") &&
          !(relation.fromActionIndex !== undefined && getAdviceRelationSurfaceForms(relation.kind)
            .indexOf(relation.text?.trim().toLowerCase() ?? "") >= 0) &&
          untranslatedWording({ text: relation.text }, locale, "concept", undefined, sourceLocale)) return true;
    }
  }

  const knownTiming = a.schedule ?? a.provisionalSchedule;
  const timing = knownTiming?.code as Wording | undefined;
  if (timing) {
    const coding = (preferredPreviewTimingCoding({ code: timing }) ??
      timing.coding?.find(item => item.display?.trim())) as FhirCoding | undefined;
    const selected = independentTimingDisplay(coding, locale, timing, knownTiming?.recurrence);
    if (selected?.retained) return true;
    // A stock translation is not a translation of the qualified scalar
    // that the formatter retained instead.
    if (selected?.scalarText && !compatibleLocale(getPrimitiveLanguage(timing._text) ?? sourceLocale, locale) ||
        selected?.scalarDisplay && !compatibleLocale(getPrimitiveLanguage(selected.scalarDisplay._display) ?? sourceLocale, locale))
      return true;
    const stock = coding ? isPreviewTimingCoding(coding) && stockTimingConcept(coding, timing.text)
      : timing.text && isPreviewTimingCoding({ code: timing.text.trim() });
    if (!selected && !stock && untranslatedWording({ ...timing, coding: coding ? [coding] : undefined },
        locale, "concept", undefined, sourceLocale)) return true;
  }
  const repeat = knownTiming?.recurrence;
  if (repeat && (untranslatedCourseUnit(repeat.startOffset, locale) && !measureUnitTranslation(repeat.startOffset, locale) ||
      untranslatedPeriodQualifier(repeat.startOffset, locale) ||
      untranslatedCourseUnit(repeat.endOffset, locale) && !measureUnitTranslation(repeat.endOffset, locale) ||
      untranslatedPeriodQualifier(repeat.endOffset, locale))) return true;
  const length = repeat?.courseLength ?? a.anchoredLength?.quantity;
  const range = repeat?.courseLengthRange ?? a.anchoredLength?.range;
  const missingLength = (measure?: CanonicalMeasure) => untranslatedPeriodQualifier(measure, locale) ||
    untranslatedCourseUnit(measure, locale) && !measureUnitTranslation(measure, locale);
  if (missingLength(length ?? range?.low) || missingLength(range?.high)) return true;
  const occurrenceDuration = repeat?.occurrenceDurationRange;
  if (untranslatedVerbatimMeasure(occurrenceDuration?.low, locale) ||
      untranslatedVerbatimMeasure(occurrenceDuration?.high, locale)) return true;
  for (const placement of repeat?.activityTiming ?? []) {
    const activity = placement.activity;
    if (untranslatedWording({ text: activity.text, coding: activity.coding ? [activity.coding] : undefined },
        locale, "activity", activity.i18n, activity.sourceLocale ??
          (graph && activity.text && instructionSourceRange(graph, activity.text) ? sourceLocale : undefined))) return true;
  }
  if (a.cycleDays) {
    const words = resolveCourseLanguage(locale);
    const wording = selectedCycleDayOneWording(a.cycleDays, locale, words);
    const concept = a.cycleDays.cycleConcept;
    const named = concept?.code ? getMedicationInstructionConcept(concept.code, concept.system) : undefined;
    const qualifier = selectedCycleQualifierWording(a.cycleDays, locale, words,
      a.provenance?.sourceTextVerified ?? syntax?.sourceProjectionVerified, named);
    if (untranslatedWording({ text: wording.retainedText }, locale, "concept", undefined, sourceLocale) ||
        untranslatedWording({ text: qualifier.retainedText }, locale, "concept", undefined, sourceLocale)) return true;
  }
  const primary = primaryAdministrationAmount(a);
  for (const amount of a.amounts ?? [])
    if (untranslatedAmountRole(amount.role, locale) || untranslatedExpression(amount.expression, locale) ||
        untranslatedExpression(amount.rateExpression, locale) ||
        untranslatedMeasure(amount.quantity, locale, amount === primary) ||
        (amount.range && doseRangeNeedsEndpointPreview(amount.range, locale)
          ? untranslatedDoseEndpoint(amount.range.low, locale) || untranslatedDoseEndpoint(amount.range.high, locale)
          : untranslatedMeasure(amount.range?.low, locale, amount === primary) ||
            untranslatedMeasure(amount.range?.high, locale, amount === primary)) ||
        untranslatedVerbatimMeasure(amount.rate, locale) ||
        untranslatedVerbatimMeasure(amount.rateRange?.low, locale) || untranslatedVerbatimMeasure(amount.rateRange?.high, locale) ||
        untranslatedVerbatimMeasure(amount.rateRatio?.numerator, locale) ||
        untranslatedVerbatimMeasure(amount.rateRatio?.denominator, locale)) return true;
  return false;
}

/**
 * Whether clinically meaningful authored text lacks wording for the requested locale.
 * Uses selected canonical meaning, registered terminology and explicit translations.
 * Generated narratives covered by selected directions are not translation obligations.
 * The supplied dosage is never changed and the SIG is never parsed again.
 */
export function hasUntranslatedText(dosage: MultilingualDosageInput | CanonicalCourse, locale: string): boolean {
  const target = normalizeLocaleTag(locale) ?? "";
  const course: CanonicalCourse = importCanonicalCourse(dosage);
  // Reuse the formatter's ownership test: a header can still supply independent
  // directions beside a timing-only member, or be the entire native course.
  const companion = course.provenance?.data._renderedInstruction as FhirR6PrimitiveElement | undefined;
  if (course.instruction?.trim()) {
    if (previewNeedsAuthoredHeader(course, course.instruction, undefined, undefined, target) && !suppliedTranslation(target, companion)) return true;
  } else {
    const missing = missingCompanionWording(companion, target);
    if (missing && previewNeedsAuthoredHeader(course, missing, undefined, missing, target)) return true;
  }
  if (untranslatedCourseUnit(course.cycleInterval, target) && !measureUnitTranslation(course.cycleInterval, target) ||
      untranslatedPeriodQualifier(course.cycleInterval, target) ||
      (course.trackCycles?.some(track =>
        untranslatedCourseUnit(track.interval, target) && !measureUnitTranslation(track.interval, target) ||
        untranslatedPeriodQualifier(track.interval, target)) ?? false) ||
      untranslatedSafety(course.safety, course.provenance?.data.safety, target)) return true;
  const batchLeftover = !Array.isArray(dosage) && "items" in dosage && dosage.meta.leftoverText?.trim();
  let batchSourceCompatible: boolean | undefined;
  for (const stage of course.stages) {
    if (untranslatedBoundary(stage.start, target) || untranslatedBoundary(stage.end, target) ||
        untranslatedSafety(stage.safety, stage.provenance?.safety, target)) return true;
    for (const administration of stage.administrations) {
      if (untranslatedAdministration(administration, target)) return true;
      if (batchLeftover)
        batchSourceCompatible = (batchSourceCompatible ?? true) &&
          compatibleLocale(administration.syntax?.instructionGraph?.sourceLocale, target);
    }
  }
  // Every source owner must agree; absent and mixed source evidence remain unknown.
  return Boolean(batchLeftover && !batchSourceCompatible);
}
