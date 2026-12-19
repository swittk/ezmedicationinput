import { measurementTextTranslation } from "./measurement-labels";
import { usesNativeMeasurementComparison } from "./instruction-action-locale-adapter";
import { realizeMedicationMeasurement, retainedMedicationMeasurementWording } from "./measurement-wording";
import { getInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { inferMedicationLocale } from "./locale-detection";
import { inheritedFrameTimeRelation, instructionSourceRange, translatedProductMethod } from "./instruction-graph-ownership";
import type { MultilingualDosageInput } from "./combine-multilingual-dosages";
import { importCanonicalCourse } from "./adapters/canonical-course";
import type { CanonicalAdministration, CanonicalBoundary, CanonicalConcept, CanonicalCourse, CanonicalDoseLimit, CanonicalSafety, CanonicalExpression, CanonicalMeasure } from "./canonical/course";
import { primaryAdministrationAmount, standardAmountRoleCode } from "./canonical/course";
import { doseRangeNeedsEndpointPreview } from "./canonical/compile";
import { boundaryContextCoding, boundaryEventWording, sourceOnlyAdministrationText, administrationOwnsSourceDirections, retainsUnverifiedMemberText, courseNeedsAuthoredHeader, componentTranslation, amountRoleCodingApplies, suppliedAmountRoleWording, independentAmountRoleText, independentTimingDisplay, stockTimingConcept } from "./canonical/format-course";
import { measureUnitTranslation, qualifiedMethodWording, registeredMethodManner, retainedNamedCycleText, selectedCycleDayOneWording } from "./format";
import { translatedCadenceTime, instructionArgumentNeedsAuthoredDirections, retainedTimeArgumentWording, qualifiedClockWording, temporalDisplayWording } from "./instruction-action-locale-adapter";
import { selectPreferredSiteCoding } from "./body-site-spatial";
import { qualifiedSiteDisplay, resolveBodySiteSpatialTargetText } from "./body-site-target";
import { adviceUsesStockWording } from "./canonical/dosage-agreement";
import { findAdditionalInstructionDefinitionByCoding, selectAdditionalInstructionCoding } from "./advice";
import { isRegisteredMeasurementUnitSymbol } from "./advice-locale-adapter";
import { firstTranslationContent, getPrimitiveLanguage, getPrimitiveTranslation } from "./fhir-translations";
import { baseLanguageTag, localizedValue, normalizeLocaleTag } from "./localization";
import { DEFAULT_BODY_SITE_SNOMED, DEFAULT_ROUTE_SYNONYMS, normalizeBodySiteKey, routeCodeFromCodings, routeCodingForDisplay, routeDisplayForFormat, selectedRouteQualification, routePrimitiveQualification, ROUTE_SNOMED, ROUTE_TEXT, getStandardDoseUnitCoding, HOUSEHOLD_VOLUME_UNITS, isEnglishMetricUnitName } from "./maps";
import { getBodySiteText } from "./body-site-lookup";
import { realizeBodySiteRestriction } from "./body-site-grammar";
import { getMedicationInstructionAction, resolveMedicationInstructionActionForMethod } from "./instruction-action-terminology";
import { getMedicationInstructionConcept, resolveMedicationInstructionConcept, instructionConceptDefinitionForWording } from "./instruction-concept-terminology";
import { defaultSymptomDefinitionByCoding, readDefaultSymptomDefinition } from "./symptom-terminology";
import { retainedStateQualifier, prnReasonCodingCoversText, selectedPrnReasonTranslation, getPrnReasonTextFallbackI18n, resolveCompletePrnWording, resolveWholePrnSymptom, resolveLocatedPrnWording, resolveConditionFindingWording } from "./prn";
import { codingSystemWithSnomedDefault } from "./snomed";
import { normalizeLoosePhraseKey } from "./utils/text";
import { hasNativeRouteWording, resolveCourseLanguage, resolveSigLocalization, selectedDoseUnitLabels } from "./i18n";
import { getDoseUnitKind, getQuantityDurationUnit, normalizeUnit } from "./unit-lexicon";
import { englishDoseUnitPlural } from "./locales/clause/en";
import { isPreviewTimingCoding, preferredPreviewTimingCoding } from "./timing-summary";
import { relationHasGrammarFeature } from "./relation-terminology";
import { conditionWordingRelation, translatedCompoundBody, inlineTranslationCoversCondition, instructionConditionRetainsAuthoredQualifier, instructionFrameRetainsAuthoredCondition, createInstructionGraphAdviceWordingChecker, conditionDisplayTranslation, codedInstructionConditionDefinition, measurementConditionWordingCovered, selectedConditionCoversMeasurementSource, measuredConditionActivityAnchor, translatedArgumentConcept, translatedArgument } from "./instruction-graph";
import type {
  AdviceArgument, AdviceFrame, CanonicalSigClause, CanonicalInstructionCondition, CanonicalInstructionGraph,
  FhirCoding, FhirR6PrimitiveElement, MedicationCondition, CanonicalPrnReasonExpr, BodySiteSpatialRelation, SymptomDefinition
} from "./types";

type Wording = CanonicalConcept & { _text?: FhirR6PrimitiveElement; i18n?: Record<string, string> };
type Kind = "advice" | "prn" | "method" | "site" | "route" | "concept" | "activity";

function compatibleLocale(source: string | undefined, target: string): boolean {
  const normalized = normalizeLocaleTag(source);
  return Boolean(normalized && (normalized === target || target.startsWith(normalized + "-") ||
    normalized.startsWith(target + "-")));
}

function suppliedTranslation(locale: string, element?: FhirR6PrimitiveElement,
  i18n?: Record<string, string>, sourceLocale?: string): boolean {
  return compatibleLocale(getPrimitiveLanguage(element) ?? sourceLocale, locale) ||
    Boolean(getPrimitiveTranslation(element, locale)?.trim() || localizedValue(i18n, locale));
}

function missingCompanionWording(
  element: FhirR6PrimitiveElement | undefined, locale: string, roleCoding?: FhirCoding
): string | undefined {
  if (!element?.extension?.length || getPrimitiveTranslation(element, locale)) return undefined;
  return firstTranslationContent(element, roleCoding
    ? content => Boolean(independentAmountRoleText(undefined, roleCoding, content)) : undefined);
}

function registeredTranslation(locale: string, i18n?: Record<string, string>): boolean {
  // The terminology's default labels are English; arbitrary authored text has no default language.
  return baseLanguageTag(locale) === "en" || localizedValue(i18n, locale) !== undefined;
}

function untranslatedWording(value: Wording | undefined, locale: string, kind: Kind = "concept",
  i18n?: Record<string, string>, sourceLocale?: string, selectedCoding?: FhirCoding): boolean {
  if (!value) return false;
  const text = value.text?.trim();
  if (kind === "method") {
    const wording = qualifiedMethodWording(value, locale);
    if (wording) return wording.retained &&
      (wording.text !== text || !compatibleLocale(getPrimitiveLanguage(value._text) ?? sourceLocale, locale));
  }
  if (suppliedTranslation(locale, value._text, i18n ?? value.i18n, text ? sourceLocale : undefined)) {
    if (kind !== "route") return false;
    const shown = routeDisplayForFormat(value, routeCodeFromCodings(value.coding), locale);
    if (!shown || typeof shown === "string" || shown.translatedTechnique) return false;
    const selected = routeCodingForDisplay(value.coding, locale);
    return shown.codingDisplay !== getPrimitiveTranslation(value._text, locale) &&
      shown.codingDisplay !== getPrimitiveTranslation(selected?._display, locale) &&
      shown.codingDisplay !== localizedValue(selected?.i18n, locale) &&
      !compatibleLocale(getPrimitiveLanguage(selected?._display), locale);
  }
  const coding = (selectedCoding ?? (kind === "site" ? selectPreferredSiteCoding(value) :
    kind === "route" ? routeCodingForDisplay(value.coding, locale) : undefined) ??
    value.coding?.[0]) as FhirCoding | undefined;
  const system = codingSystemWithSnomedDefault(coding);
  let definition: { i18n?: Record<string, string> } | undefined;
  let complete = false;
  let prnWhole: Readonly<SymptomDefinition> | null | undefined;
  if (kind === "advice") {
    const display = temporalDisplayWording(text, selectAdditionalInstructionCoding(value.coding), locale);
    if (display) return display.retained;
    complete = adviceUsesStockWording(value);
    definition = coding?.code && system ? findAdditionalInstructionDefinitionByCoding(system, coding.code) : undefined;
  } else if (kind === "prn") {
    prnWhole = resolveWholePrnSymptom(text || coding?.display?.trim(), readDefaultSymptomDefinition) ?? null;
    const wording = resolveCompletePrnWording({ text, coding }, prnWhole);
    definition = wording?.symptom ?? (coding?.code && system ? defaultSymptomDefinitionByCoding(system, coding.code) : undefined);
    complete = Boolean(wording && (!wording.site ||
      registeredTranslation(locale, wording.site.definition?.i18n ?? wording.site.coding?.i18n))) ||
      Boolean(!text && !coding?.display?.trim() && definition);
  } else if (kind === "method") {
    definition = resolveMedicationInstructionActionForMethod({ text, coding }) ??
      registeredMethodManner({ text, coding });
    complete = Boolean(definition);
  } else if (kind === "route") {
    const label = text ?? coding?.display?.trim();
    const key = label?.trim().replace(/\s+/gu, " ").toLowerCase();
    const registered = key ? DEFAULT_ROUTE_SYNONYMS[key] : undefined;
    const codedRoute = routeCodeFromCodings(value.coding);
    const route = codedRoute ?? registered?.code;
    if (routePrimitiveQualification(text, value._text, route)) return true;
    // Check the complete selected route wording before the native-code exit.
    if (!localizedValue(coding?.i18n, locale) && !getPrimitiveTranslation(coding?._display, locale)) {
      const retained = coding && selectedRouteQualification(coding, text ? codedRoute : route, text);
      // A language tag on a generic scalar does not cover a retained companion.
      if (retained) return retained !== coding?.display?.trim() || !compatibleLocale(getPrimitiveLanguage(coding._display), locale);
    }
    complete = Boolean(route && (!label ||
      registered && registered.text === ROUTE_TEXT[registered.code] ||
      key === ROUTE_TEXT[route]?.toLowerCase() || key === ROUTE_SNOMED[route].display.toLowerCase()));
    if (complete && route && hasNativeRouteWording(locale, codedRoute, label)) return false;
  } else if (kind === "site") {
    const registered = text ? DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(text)] : undefined;
    const codedText = !text && coding?.code ? getBodySiteText(coding) : undefined;
    if (qualifiedSiteDisplay(coding, codedText ?? text, text)) return !suppliedTranslation(locale, coding?._display, coding?.i18n);
    definition = registered ?? (codedText ? DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(codedText)] : undefined);
    complete = Boolean(definition);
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
  if (complete && (registeredTranslation(locale, definition?.i18n) ||
      suppliedTranslation(locale, coding?._display, coding?.i18n) &&
        (kind !== "prn" || prnReasonCodingCoversText({ text, coding }, prnWhole)))) return false;
  // A display translation belongs to the complete display, never to an added qualifier.
  if ((!text || text === coding?.display) &&
      suppliedTranslation(locale, coding?._display, coding?.i18n) &&
      (kind !== "route" || !text ||
        routeDisplayForFormat(value, routeCodeFromCodings(value.coding), locale) !== text)) return false;
  return Boolean(text || coding?.display?.trim() || kind === "route" && complete ||
    missingCompanionWording(value._text, locale) ||
    kind === "method" && missingCompanionWording(coding?._display, locale));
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
      return baseLanguageTag(locale) === "en" && isEnglishMetricUnitName(authoredLabel);
    if (factorLabel?.long.trim() || factorLabel?.short.trim() || baseLanguageTag(locale) === "en") return true;
    const kind = getDoseUnitKind(canonical);
    return canonical === code || (kind === "metric" || kind === "biologic_unit") &&
      !HOUSEHOLD_VOLUME_UNITS.some(household => household === canonical);
  })?.system === "http://unitsofmeasure.org") return false;
  // The multilingual unit registry proves meaning, not the language of a retained alias.
  return !(baseLanguageTag(locale) === "en" && getDoseUnitKind(normalized ?? text) &&
    (normalized?.toLowerCase() === text.toLowerCase() || englishDoseUnitPlural(text.toLowerCase()) !== undefined));
}

function untranslatedVerbatimMeasure(measure: CanonicalMeasure | undefined, locale: string): boolean {
  const text = (measure?.unit ?? measure?.code)?.trim();
  const companion = (measure as (CanonicalMeasure & { _unit?: FhirR6PrimitiveElement }) | undefined)?._unit;
  if (suppliedTranslation(locale, companion)) return false;
  // A unit code does not translate a supplied rate qualification.
  if (!measure?.unit?.trim() && missingCompanionWording(companion, locale)) return true;
  return !!text && untranslatedVerbatimUnitLabel(text, locale);
}

function untranslatedVerbatimUnitLabel(text: string, locale: string): boolean {
  // Carrier and rate units are emitted verbatim. An available translation or a matching
  // physical code cannot cover different wording that remains in the output.
  const labels = selectedDoseUnitLabels(locale);
  if (registeredDoseUnitLabel(text, labels)) return false;
  // The whole registered English infusion rate can be literal even when
  // the corresponding standalone dose label would be unrecognized.
  if (baseLanguageTag(locale) === "en" && getDoseUnitKind(text) === "infusion_rate") return false;
  return getStandardDoseUnitCoding(text, (canonical, code, authoredLabel) => {
    if (baseLanguageTag(locale) === "en" || authoredLabel === code) return true;
    const kind = getDoseUnitKind(canonical);
    return authoredLabel.toLowerCase() === canonical.toLowerCase() &&
      (kind === "metric" || kind === "biologic_unit") &&
      !HOUSEHOLD_VOLUME_UNITS.some(household => household === canonical);
  })?.system !== "http://unitsofmeasure.org";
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

function untranslatedArgument(
  argument: AdviceArgument, locale: string, sourceLocale?: string, timeRelation = argument.relation, conditionTiming = false
): boolean {
  if (compatibleLocale(sourceLocale, locale)) return false;
  if (argument.quantity && (argument.quantity.value !== undefined ||
      argument.quantity.range?.low !== undefined || argument.quantity.range?.high !== undefined)) {
    if (untranslatedUnit(argument.quantity.unit, locale, argument.quantity.fieldMetadata?.unit?._valueString))
      return true;
    if (conditionTiming) {
      const anchor = measuredConditionActivityAnchor(argument, locale);
      if (anchor) return anchor.retained;
    }
    if (instructionArgumentNeedsAuthoredDirections(argument, locale)) return true;
    if ((argument.role === "time" || argument.role === "activity") &&
        untranslatedWording({ text: retainedTimeArgumentWording(argument, locale, translatedArgument(argument, locale, timeRelation), timeRelation) },
          locale, "concept", undefined, sourceLocale)) return true;
    const nominal = argument.normalized;
    const entity = argument.role === "destination" || argument.role === "substance" ||
      argument.role === "object" || argument.role === "theme" ||
      argument.role === "material" || argument.role === "container";
    const nominalUnit = nominal && normalizeUnit(nominal);
    if (entity && nominal && nominal !== argument.quantity.unit &&
        (!nominalUnit || nominalUnit !== normalizeUnit(argument.quantity.unit ?? "")))
      return untranslatedWording({ text: nominal, coding: argument.coding ? [argument.coding] : argument.codings },
        locale, "concept", argument.i18n, sourceLocale);
    return false;
  }
  if (conditionTiming && argument.role === "time") {
    const retained = qualifiedClockWording(argument, sourceLocale ?? "en", locale);
    if (retained) return untranslatedWording({ text: retained.qualifier }, locale, "concept", undefined, sourceLocale);
  }
  if (argument.role === "time" && translatedCadenceTime(argument, locale, timeRelation)) return false;
  if (suppliedTranslation(locale, undefined, argument.i18n)) return false;
  const definition = argument.conceptId ? getMedicationInstructionConcept(argument.conceptId) : undefined;
  // Selected concept translations cover a whole registered nominal, not arbitrary qualified wording.
  if (definition && resolveMedicationInstructionConcept(argument.text)?.code === definition.code &&
      registeredTranslation(locale, definition.i18n)) return false;
  return untranslatedWording({ text: argument.text, coding: argument.coding ? [argument.coding] : argument.codings },
    locale, argument.role === "site" ? "site" : "concept", undefined, sourceLocale);
}

function untranslatedCondition(condition: MedicationCondition | undefined, locale: string, sourceLocale?: string,
  suppliedName = false): boolean {
  if (!condition || compatibleLocale(sourceLocale, locale)) return false;
  switch (condition.kind) {
    case "not": return untranslatedCondition(condition.condition, locale, sourceLocale);
    case "all": case "any":
      return condition.conditions.some(item => untranslatedCondition(item, locale, sourceLocale));
    case "measurement": {
      if (!resolveSigLocalization(locale)) return true;
      if (!suppliedName) {
        const words = resolveCourseLanguage(locale);
        const name = condition.name.toLowerCase();
        const translated = words.lookupMeasurementName
          ? words.lookupMeasurementName(name) : words.measurementName(name);
        if (!translated?.trim()) return true;
      }
      const unit = condition.unit?.trim();
      if (!unit || isRegisteredMeasurementUnitSymbol(unit)) return false;
      // The measurement realizer retains this exact unit; dose-label translations
      // and aliases do not replace it. Only an unchanged registered symbol is neutral.
      const coding = getStandardDoseUnitCoding(unit);
      return coding?.system !== "http://unitsofmeasure.org" || coding.code !== unit;
    }
    case "state": {
      if (condition.wording) return untranslatedGraphCondition(condition.wording, locale, sourceLocale);
      const definition = condition.finding && resolveConditionFindingWording(condition.finding.system, condition.finding.code, condition.name);
      if (definition) {
        const qualifier = retainedStateQualifier(condition.name, condition.text, condition.finding, definition, condition.expected);
        return Boolean(qualifier && untranslatedWording({ text: qualifier.text }, locale, "concept", undefined, sourceLocale)) ||
          !registeredTranslation(locale, definition.conditionI18n ?? definition.i18n);
      }
      // An uncoded observation name is emitted unchanged. Available translations
      // of a recognized symptom do not translate that independent label.
      const wording = resolveWholePrnSymptom(condition.name);
      if (!wording) return Boolean(condition.name.trim());
      const name = normalizeLoosePhraseKey(condition.name);
      return name !== normalizeLoosePhraseKey(localizedValue(wording.conditionI18n, locale) ?? "") &&
        name !== normalizeLoosePhraseKey(localizedValue(wording.i18n, locale) ?? "") &&
        !(baseLanguageTag(locale) === "en" && name === normalizeLoosePhraseKey(wording.text ?? ""));
    }
    case "text": return Boolean(condition.text.trim());
  }
}

function untranslatedGraphCondition(condition: CanonicalInstructionCondition, locale: string, sourceLocale?: string): boolean {
  if ("operator" in condition)
    return condition.operands.some(item => untranslatedGraphCondition(item, locale, sourceLocale));
  if (condition.measurement) {
    const supplied = suppliedTranslation(locale, undefined, condition.i18n, sourceLocale);
    if (supplied && measurementConditionWordingCovered(condition, locale)) return false;
    const translated = measurementTextTranslation(condition, locale);
    if (translated && measurementConditionWordingCovered(condition, locale, translated)) return false;
    const suppliedName = Boolean(translated && usesNativeMeasurementComparison(getInstructionActionLocaleAdapter(locale)));
    if (untranslatedCondition(condition.measurement, locale, sourceLocale, suppliedName)) return true;
    if (translated || compatibleLocale(sourceLocale, locale)) return false;
    if (supplied && selectedConditionCoversMeasurementSource(condition) &&
        getInstructionActionLocaleAdapter(locale).renderConditionMeasurement) return false;
    const canonical = realizeMedicationMeasurement(condition.measurement);
    const comparison = realizeMedicationMeasurement(condition.measurement, resolveCourseLanguage(locale));
    return retainedMedicationMeasurementWording(condition.measurement.text, canonical, comparison, condition.normalized) !== undefined;
  }
  if (suppliedTranslation(locale, undefined, condition.i18n, sourceLocale)) return false;
  if (condition.quantity) return untranslatedArgument(condition, locale, sourceLocale);
  if (conditionDisplayTranslation(condition, locale)) return false;
  const definition = codedInstructionConditionDefinition(condition);
  const finiteForm = condition.aspect !== "worsens" && localizedValue(definition?.conditionI18n, locale);
  const label = translatedArgumentConcept(condition, locale).trim();
  if (definition?.text && baseLanguageTag(locale) === "en" && label === definition.text) {
    // Registered findings use their English name as the default.
    // Check the source too: a matching code alone cannot account
    // for a differently qualified or independently authored label.
    const coding = condition.coding;
    const system = coding && codingSystemWithSnomedDefault(coding);
    if (system && coding?.code && condition.text.trim()) {
      const source = condition.text;
      const adapter = condition.aspect &&
        getInstructionActionLocaleAdapter(sourceLocale ?? inferMedicationLocale(source));
      const nominal = condition.aspect === "persists" && adapter ? adapter.parseConditionPersistence(source).body
        : condition.aspect === "worsens" && adapter ? adapter.parseConditionWorsening?.(source) : source;
      if (nominal && resolveConditionFindingWording(system, coding.code, nominal)?.text === label) return false;
    }
  }
  return !finiteForm && Boolean(label);
}

function untranslatedFrame(
  frame: AdviceFrame, locale: string, sourceLocale?: string,
  graph?: CanonicalInstructionGraph, actionIndex?: number, method?: CanonicalSigClause["method"]
): boolean {
  if (compatibleLocale(sourceLocale, locale)) return false;
  if (instructionFrameRetainsAuthoredCondition(frame, graph?.relations, actionIndex, graph?.sourceText, sourceLocale, locale, graph)) return true;
  const predicate = frame.predicate;
  const definition = getMedicationInstructionAction(predicate.lemma);
  if (!suppliedTranslation(locale, undefined, predicate.i18n) &&
      (!definition || !registeredTranslation(locale, definition.i18n))) return true;
  for (const argument of frame.args) {
    if (method && translatedProductMethod(frame, argument, method, locale)) continue;
    if (untranslatedArgument(argument, locale, undefined, argument.role === "time"
        ? argument.relation ?? inheritedFrameTimeRelation(frame) : argument.relation)) return true;
  }
  return false;
}

function graphRepresents(graph: CanonicalInstructionGraph | undefined, text: string | undefined): boolean {
  return Boolean(text && graph?.actions.length && graph.coverage?.complete && graph.sourceText.includes(text));
}

function untranslatedPeriodQualifier(period: CanonicalMeasure | undefined, locale: string): boolean {
  const unit = (period as CanonicalMeasure & { _unit?: FhirR6PrimitiveElement } | undefined)?._unit;
  if (!unit?.extension?.length || measureUnitTranslation(period, locale)) return false;
  const code = getQuantityDurationUnit(period);
  return !!code && !!firstTranslationContent(unit, label => getQuantityDurationUnit({ unit: label }) !== code);
}

function untranslatedBoundary(boundary: CanonicalBoundary | undefined, locale: string): boolean {
  if (!boundary) return false;
  if (untranslatedPeriodQualifier(boundary.displacement, locale) ||
      untranslatedPeriodQualifier(boundary.displacementRange?.low, locale) ||
      untranslatedPeriodQualifier(boundary.displacementRange?.high, locale)) return true;
  const context = boundary.contextCode, coding = boundaryContextCoding(boundary);
  const companion = boundary.provenance?._text as FhirR6PrimitiveElement | undefined;
  const { context: event, whole, separateReference } = boundaryEventWording(boundary, coding, locale);
  // An unmeasured opening can be expressed by the whole occurrence label
  // alone. Its translation and the event's own translation are independent.
  if (whole && boundary.displacement?.value === undefined && !boundary.displacementRange)
    return !suppliedTranslation(locale, companion) || !!separateReference &&
      !suppliedTranslation(locale, (boundary.contextReference as { _display?: FhirR6PrimitiveElement } | undefined)?._display);
  const registered = context?.text && instructionConceptDefinitionForWording(context.text.trim(), coding);
  if (!(registered && registeredTranslation(locale, registered.i18n)) &&
      untranslatedWording(context, locale, "concept", undefined, undefined, coding)) return true;
  const reference = boundary.contextReference as { display?: string; _display?: FhirR6PrimitiveElement } | undefined;
  if (reference) {
    // A whole translation can stand alone, but an offset can still name the reference.
    if (!event && (!whole || boundary.displacement?.value !== undefined || boundary.displacementRange) &&
        (reference.display?.trim() ? untranslatedWording({ text: reference.display, _text: reference._display }, locale)
          : missingCompanionWording(reference._display, locale))) return true;
  }
  return boundary.description?.trim()
    ? boundary.description !== boundary.contextCode?.text && !suppliedTranslation(locale, companion)
    : Boolean(missingCompanionWording(companion, locale));
}

function untranslatedExpression(expression: CanonicalExpression | undefined, locale: string): boolean {
  const value = expression as (CanonicalExpression & { _description?: FhirR6PrimitiveElement }) | undefined;
  return value?.description?.trim() ? !suppliedTranslation(locale, value._description)
    : Boolean(missingCompanionWording(value?._description, locale));
}

function untranslatedLimits(limits: readonly CanonicalDoseLimit[] | undefined, locale: string): boolean {
  for (const limit of limits ?? []) {
    const metadata = limit.provenance as { _text?: FhirR6PrimitiveElement } | undefined;
    const periodUnit = limit.period?.value !== undefined && Number.isFinite(limit.period.value)
      ? getQuantityDurationUnit(limit.period) : undefined;
    const temporalWording = periodUnit && resolveCourseLanguage(locale).timeUnit(periodUnit, limit.period?.value);
    if (temporalWording && untranslatedPeriodQualifier(limit.period, locale)) return true;
    if ((limit.text?.trim() ? !suppliedTranslation(locale, metadata?._text)
          : missingCompanionWording(metadata?._text, locale)) ||
        untranslatedExpression(limit.expression, locale) || untranslatedMeasure(limit.amount, locale) ||
        !temporalWording && untranslatedMeasure(limit.period, locale)) return true;
  }
  return false;
}

function untranslatedSafety(safety: CanonicalSafety | undefined, raw: unknown, locale: string): boolean {
  if (!safety) return false;
  const companion = raw as { _ifExceeded?: FhirR6PrimitiveElement } | undefined;
  const missing = safety.ifExceeded?.trim() ? !suppliedTranslation(locale, companion?._ifExceeded)
    : Boolean(missingCompanionWording(companion?._ifExceeded, locale));
  return missing || untranslatedLimits(safety.limits, locale);
}

function untranslatedAmountRole(role: Wording | undefined, locale: string): boolean {
  if (!role || suppliedAmountRoleWording(role, locale) !== undefined) return false;
  const standard = role.coding?.find(standardAmountRoleCode);
  const text = role.text?.trim();
  // An independent qualification may live on a local Coding beside the standard role.
  for (const item of role.coding ?? []) {
    const coding = item as FhirCoding;
    if (amountRoleCodingApplies(text, coding) &&
        missingCompanionWording(coding._display, locale, standard)) return true;
  }
  if (standard && !text) return Boolean(independentAmountRoleText(role, standard) ||
    missingCompanionWording(role._text, locale, standard));
  if (standard && !independentAmountRoleText(role, standard))
    return Boolean(missingCompanionWording(role._text, locale, standard));
  return Boolean(!text && missingCompanionWording(role._text, locale)) ||
    untranslatedWording(role, locale, "concept", undefined, undefined, standard);
}

function untranslatedPrnReason(
  reason: CanonicalPrnReasonExpr, raw: Wording | undefined, locale: string, sourceLocale?: string
): boolean {
  const requested = localizedValue(reason.i18n, locale);
  const selected = selectedPrnReasonTranslation(reason, locale);
  // A retained qualification from another locale takes precedence over a
  // stock noun. Only the selected whole label can cover that wording.
  if (selected && selected !== requested) return true;
  const i18n = requested !== undefined ? reason.i18n : getPrnReasonTextFallbackI18n(reason, locale) ?? reason.i18n;
  if (!reason.text?.trim() && !reason.coding?.display?.trim() &&
      !localizedValue(i18n, locale) && missingCompanionWording(raw?._text, locale)) return true;
  if (untranslatedWording({ text: reason.text, coding: reason.coding ? [reason.coding] : undefined,
      _text: !reason.text || raw?.text === reason.text ? raw?._text : undefined }, locale, "prn", i18n, sourceLocale)) return true;
  const spatial = reason.spatialRelation;
  if (!spatial) return false;
  const wording = localizedValue(i18n, locale) ?? reason.text ?? reason.coding?.display;
  if (resolveLocatedPrnWording(reason, wording)?.coversSpatialRelation) return false;
  return untranslatedSpatialTarget(spatial, locale, sourceLocale);
}

function untranslatedSpatialTarget(
  spatial: BodySiteSpatialRelation, locale: string, sourceLocale?: string
): boolean {
  const target = resolveBodySiteSpatialTargetText(spatial);
  if (target === undefined) return resolveBodySiteSpatialTargetText(spatial, locale) === undefined &&
    Boolean(missingCompanionWording(spatial.targetTextSource?._valueString, locale) ||
      missingCompanionWording(spatial.targetConcept?._text, locale));
  // Use the same selected target and primitive precedence as the preview.
  // A symptom translation does not cover a separately appended location.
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
  // The first rate ratio can name the carrier even without a separate volume.
  const carrierMaterial = a.carrierMaterial ?? syntax?.clinicalQuantity?.carrierMaterial?.text;
  // The graph's locale covers authored instructions. A separately supplied
  // method can have its own wording and its own language metadata.
  const methodLocale = graph && a.method?.text && compatibleLocale(sourceLocale, locale) &&
      !instructionSourceRange(graph, a.method.text)
    ? inferMedicationLocale(a.method.text) : sourceLocale;
  if (untranslatedWording(a.route, locale, "route", undefined, sourceLocale) ||
      untranslatedWording(a.method, locale, "method", undefined, methodLocale) ||
      untranslatedWording(a.target, locale, "site", syntax?.site?.i18n, sourceLocale) ||
      syntax?.site?.restrictions?.some(restriction => !realizeBodySiteRestriction(restriction, locale)) ||
      a.siteSpatialRelation && untranslatedSpatialTarget(a.siteSpatialRelation, locale, sourceLocale) ||
      carrierMaterial && untranslatedWording({ text: carrierMaterial }, locale, "concept", undefined, sourceLocale) ||
      untranslatedVerbatimMeasure(a.carrierVolume, locale) ||
      untranslatedCondition(a.predicate, locale, sourceLocale) ||
      untranslatedCondition(a.calendarPredicate, locale, sourceLocale) ||
      untranslatedBoundary(a.phaseStart, locale) || untranslatedBoundary(a.phaseEnd, locale) ||
      (untranslatedCourseUnit(a.phaseOrigin, locale) && !measureUnitTranslation(a.phaseOrigin, locale) ||
        untranslatedPeriodQualifier(a.phaseOrigin, locale)) ||
      untranslatedSafety(a.safety, a.provenance?.data.safety ?? a.provenance?.retained?.safety, locale) || untranslatedLimits(a.limits, locale)) return true;

  const reference = a.siteReference as { display?: string; _display?: FhirR6PrimitiveElement } | undefined;
  if (reference?.display || reference?._display) {
    const siteCode = selectPreferredSiteCoding(a.target);
    const targetSuppliesWording = a.target?.text !== undefined ||
      Boolean(siteCode?.code && (getBodySiteText(siteCode) ?? siteCode.display) !== undefined) ||
      Boolean(a.target?.coding?.some(coding => coding.display));
    if (!targetSuppliesWording && (reference.display?.trim()
      ? untranslatedWording({ text: reference.display, _text: reference._display }, locale, "site")
      : missingCompanionWording(reference._display, locale))) return true;
  }

  // A rate without a duration may leave the authored directions alongside
  // structured facts. Use the preview's ownership proof for that text.
  const retainedDirections = sourceOnlyAdministrationText(a) ||
    a.text?.trim() && (retainsUnverifiedMemberText(a, graph, a.text) ||
      !administrationOwnsSourceDirections(a, graph, a.text));
  const memberText = a.provenance?.data._text as FhirR6PrimitiveElement | undefined;
  if (retainedDirections && !suppliedTranslation(locale, memberText, undefined, sourceLocale)) return true;
  if (!a.text?.trim() && missingCompanionWording(memberText, locale)) return true;

  const patient = a.patientInstruction;
  const patientElement = a.provenance?.data._patientInstruction as FhirR6PrimitiveElement | undefined;
  if (!patient?.trim() && patientElement && missingCompanionWording(patientElement, locale) &&
      !localizedValue(syntax?.patientInstructionI18n, locale)) return true;
  const patientTranslated = suppliedTranslation(locale, patientElement, syntax?.patientInstructionI18n, sourceLocale);
  const patientCovers = (text: string) => Boolean(patientTranslated && patient?.includes(text));
  if (patient?.trim() && !patientTranslated && !graphRepresents(graph, patient)) return true;

  for (const leftover of syntax?.leftovers ?? [])
    if (leftover.text.trim() && !compatibleLocale(sourceLocale, locale) && !patientCovers(leftover.text)) return true;

  const reasons = syntax?.prn?.reasons;
  const rawReasons = a.provenance?.data.asNeededFor as Wording[] | undefined;
  if (reasons?.length) {
    for (let i = 0; i < reasons.length; i++) {
      const reason = reasons[i];
      if (untranslatedPrnReason(reason, rawReasons?.[i], locale, sourceLocale)) return true;
    }
  } else if (syntax?.prn?.reason) {
    const reason = syntax.prn.reason;
    if (untranslatedPrnReason(reason, rawReasons?.[0], locale, sourceLocale)) return true;
  }

  let graphOwnsAdviceWording: ReturnType<typeof createInstructionGraphAdviceWordingChecker> | undefined;
  for (let i = 0; i < (a.additionalInstructions?.length ?? 0); i++) {
    const row = a.additionalInstructions![i], selected = syntax?.additionalInstructions?.[i];
    if (!untranslatedWording(row, locale, "advice", selected?.i18n, sourceLocale)) continue;
    if (graph?.actions.length && selected &&
        (graphOwnsAdviceWording ??= createInstructionGraphAdviceWordingChecker(graph, locale))(selected)) continue;
    // Only selected grammar/row-graph evidence licenses frames as whole wording.
    // A code's materialized stock template cannot erase an authored qualifier.
    if (selected?.frames?.length && selected.evidence?.length) {
      for (const frame of selected.frames) if (untranslatedFrame(frame, locale, sourceLocale)) return true;
    } else return true;
  }

  if (graph) {
    for (const span of graph.opaqueSpans ?? [])
      if (span.text.trim() && !compatibleLocale(sourceLocale, locale) && !patientCovers(span.text)) return true;
    for (let index = 0; index < graph.actions.length; index++) {
      const frame = graph.actions[index];
      if (!patientCovers(frame.sourceText) && untranslatedFrame(frame, locale, sourceLocale, graph, index,
          graph.primaryOwnership?.administrationActionIndex === index ? syntax?.method : undefined)) return true;
    }
    for (const relation of graph.relations ?? []) {
      if (relation.text && patientCovers(relation.text)) continue;
      if (inlineTranslationCoversCondition(graph, relation, locale)) continue;
      const wording = conditionWordingRelation(graph, relation);
      if (translatedCompoundBody(wording, sourceLocale ?? "en", locale)) continue;
      if (!compatibleLocale(sourceLocale, locale) &&
          instructionConditionRetainsAuthoredQualifier(wording, sourceLocale ?? "en", locale)) return true;
      if (relation.condition && untranslatedGraphCondition(relation.condition, locale, sourceLocale)) return true;
      if (!relation.condition && relationHasGrammarFeature(relation.kind, "conditionScope") &&
          untranslatedWording({ text: relation.text }, locale, "concept", undefined, sourceLocale)) return true;
      if (relation.conditionTiming && untranslatedArgument(relation.conditionTiming, locale, sourceLocale,
          relation.conditionTiming.relation, true)) return true;
    }
  }

  const knownTiming = a.schedule ?? a.provisionalSchedule;
  const timing = knownTiming?.code as Wording | undefined;
  if (timing) {
    const coding = (preferredPreviewTimingCoding({ code: timing }) ??
      timing.coding?.find(item => item.display?.trim())) as FhirCoding | undefined;
    const selected = independentTimingDisplay(coding, locale, timing);
    if (selected?.retained) return true;
    if (selected?.scalarDisplay && coding &&
        untranslatedWording({ coding: [coding] }, locale, "concept", undefined, sourceLocale)) return true;
    const stock = coding && isPreviewTimingCoding(coding) && stockTimingConcept(coding, timing.text);
    if ((!selected || selected.scalarConcept) && !stock && untranslatedWording({ ...timing, coding: coding ? [coding] : undefined },
        locale, "concept", undefined, sourceLocale)) return true;
  }
  const repeat = knownTiming?.recurrence;
  if (untranslatedPeriodQualifier(repeat?.startOffset, locale) ||
      untranslatedPeriodQualifier(repeat?.endOffset, locale)) return true;
  const length = repeat?.courseLength ?? a.anchoredLength?.quantity;
  const range = repeat?.courseLengthRange ?? a.anchoredLength?.range;
  if (untranslatedCourseUnit(length ?? range?.low, locale) || untranslatedPeriodQualifier(length ?? range?.low, locale) ||
      untranslatedCourseUnit(range?.high, locale) || untranslatedPeriodQualifier(range?.high, locale)) return true;
  const occurrenceDuration = repeat?.occurrenceDurationRange;
  if (untranslatedVerbatimMeasure(occurrenceDuration?.low, locale) ||
      untranslatedVerbatimMeasure(occurrenceDuration?.high, locale)) return true;
  for (const placement of repeat?.activityTiming ?? []) {
    const activity = placement.activity;
    if (untranslatedWording({ text: activity.text, coding: activity.coding ? [activity.coding] : undefined },
        locale, "activity", activity.i18n, activity.sourceLocale ?? sourceLocale)) return true;
  }
  if (a.cycleDays) {
    const words = resolveCourseLanguage(locale);
    const wording = selectedCycleDayOneWording(a.cycleDays, locale, words);
    if (untranslatedWording({ text: wording.retainedText }, locale, "concept", undefined, sourceLocale)) return true;
    if (words.namedCycleTiming &&
        untranslatedWording({ text: retainedNamedCycleText(a.cycleDays) }, locale, "concept", undefined, sourceLocale))
      return true;
  }
  const primary = primaryAdministrationAmount(a);
  for (const amount of a.amounts ?? []) {
    // Endpoint-specific wording is a separately rendered range even
    // when this is the only amount on the administration.
    const primaryRange = amount === primary && !!amount.range && !doseRangeNeedsEndpointPreview(amount.range);
    if (untranslatedAmountRole(amount.role, locale) || untranslatedExpression(amount.expression, locale) ||
        untranslatedExpression(amount.rateExpression, locale) ||
        untranslatedMeasure(amount.quantity, locale, amount === primary) ||
        untranslatedMeasure(amount.range?.low, locale, primaryRange) || untranslatedMeasure(amount.range?.high, locale, primaryRange) ||
        untranslatedVerbatimMeasure(amount.rate, locale) ||
        untranslatedVerbatimMeasure(amount.rateRange?.low, locale) || untranslatedVerbatimMeasure(amount.rateRange?.high, locale) ||
        untranslatedVerbatimMeasure(amount.rateRatio?.numerator, locale) ||
        untranslatedVerbatimMeasure(amount.rateRatio?.denominator, locale)) return true;
  }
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
    if (courseNeedsAuthoredHeader(course, course.instruction, member => componentTranslation(member, target)) && !suppliedTranslation(target, companion)) return true;
  } else {
    const missing = missingCompanionWording(companion, target);
    if (missing && courseNeedsAuthoredHeader(course, missing, member => componentTranslation(member, target))) return true;
  }
  if (untranslatedSafety(course.safety, course.provenance?.data.safety, target)) return true;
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
