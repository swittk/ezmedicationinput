import type { BodySiteFeatureStructure } from "./body-site-grammar";
import { getMedicationInstructionAction, medicationInstructionActionLocaleRealizerConfig } from "./instruction-action-terminology";
import { BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N, BODY_SITE_ATTRIBUTIVE_MODIFIERS,
  BODY_SITE_BARE_NOMINAL_PREFIX_I18N, BODY_SITE_BARE_NOMINAL_PREFIXES, BODY_SITE_POSTPOSITIVE_MODIFIERS,
  ACTION_COORDINATION_CONNECTORS, ACTION_DIRECTIVE_PREFIXES, INSTRUCTION_QUANTITY_UNIT_LABELS,
  ALTERNATE_INTERVAL_QUANTITIES, CLOCK_LEAD_TOKENS, EVERY_INTERVAL_TOKENS_DATA, FREQUENCY_ADVERB_UNITS_DATA,
  FREQUENCY_SIMPLE_WORDS_DATA, FREQUENCY_NUMBER_WORDS_DATA, FREQUENCY_TIMES_WORDS_DATA, FREQUENCY_CONNECTOR_WORDS_DATA,
  ACTION_DIRECTIVE_SUBJECTS, directivesStartingWith, CALENDAR_EXCLUSION_TOKENS, compactFrequencyParts, compactIntervalParts, mapIntervalUnit, mapPeriodUnitLabel, weeklyWeekdayFromSurface, normalizeTokenLower, parseClockAt, eventTimingExpressionAt, eventRelativeTimeAt, clinicalDurationAt, elapsedDurationInUnit, DAY_RANGE_CONNECTORS } from "./hpsg/lexical-classes";
import lexicalClasses from "./hpsg/lexical-classes.json";
import { applyLocaleLexicon } from "./lexer/locale";
import { hasDayOfWeekMeaning } from "./lexer/meaning";
import { pushTextToken } from "./lexer/lex";
import { classifyLexKind, scanSurfaceTokens } from "./lexer/surface";
import { listMedicationSurfaceSegmenters } from "./lexer/surface-segmenter";
import { LexKind, SurfaceTokenKind, type LexToken } from "./lexer/token-types";
import { EVENT_TIMING_TOKENS, BODY_SITE_LATERALITIES, DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey, routeCodeFromCodings } from "./maps";
import {
  getAdviceRelationDefinition,
  getBodySiteRelationRealization,
  getUniqueAdviceRelationByGrammarFeature,
  localizeAdviceRelation,
  relationHasGrammarFeature,
  relationHasSemanticClass,
  resolveActionRelationSurfaceByGrammarFeature, resolveActionRelationSurface, resolveEventOffsetRelationSurface
} from "./relation-terminology";
import { baseLanguageTag, localizedValue, type CourseLanguage } from "./localization";
import { joinThaiConstituents, thaiText } from "./utils/text";
import { getQuantityDurationUnit } from "./unit-lexicon";
import { isCompleteMeasurementComparison, isMeasurementName, medicationConditionLexicalFeatures } from "./medication-condition";
import { inferMedicationLocale, shouldJoinAdjacentSourceTokens } from "./locale-detection";
import { joinMeasuredNominal, joinLocalizedTokens, localizedTimeArgument, localeRealizationProfile, thaiNegatedModalityPrefix } from "./locale-realization";
import { isAuthoredMeasuredTime, resolveMedicationInstructionConcept, getMedicationInstructionConcept, argumentFromConceptDefinition } from "./instruction-concept-terminology";
import { ENGLISH_COURSE, ENGLISH_DAY_NAMES } from "./locales/course/en";
import { THAI_COURSE, THAI_DAY_NAMES } from "./locales/course/th";
import {
  type BodySiteRestriction,
  AdviceArgument,
  AdviceArgumentRole,
  AdviceFrame,
  AdviceModality,
  EventTiming,
  RouteCode,
  AdvicePolarity,
  AdviceRelation,
  MedicationInstructionActionDefinition,
  type MedicationCondition,
  type MedicationInstructionConceptDefinition,
  type CanonicalAdditionalInstructionExpr,
  MedicationInstructionActionRealizer
} from "./types";

export interface InstructionActionRealizationInput {
  frame: AdviceFrame;
  locale: string;
  label: string;
  modalityText?: string;
  amount?: string;
  theme?: string;
  /** Nominal selected by the shared action valence, independent of its lexical role. */
  selectedObject?: AdviceArgument;
  container?: string;
  destination?: string;
  site?: string;
  substance?: string;
  result?: string;
  activity?: string;
  selectedActivity?: AdviceArgument;
  time?: string;
  /** Selected Time's explicit or licensed inherited relation. */
  timeRelation?: AdviceRelation;
  /** Optional output evidence requested by action composition. Set only
   * at the branch that actually includes the selected Time in its wording. */
  timeWasRendered?: boolean;
  duration?: string;
  material?: string;
  manner?: string;
  realizerConfig?: MedicationInstructionActionDefinition["realizerConfig"];
  definition?: MedicationInstructionActionDefinition;
  translateArgumentConcept: (arg: AdviceArgument) => string;
  translateQuantity: (quantity: NonNullable<AdviceArgument["quantity"]>) => string;
}

export interface BodySiteRestrictionRealizationInput {
  restriction: BodySiteRestriction;
  relation: string;
  predicateTranslation?: string;
  conditionTranslation?: string;
  symptomTranslation?: string;
}

type InstructionObjectOrdinal = "first" | "second" | "third" | "fourth" | "fifth";
type InstructionObjectDeterminer = "definite" | "indefinite" | "addressee" | "distal" | "restrictive" |
  "additional" | InstructionObjectOrdinal;
const THAI_OBJECT_ORDINALS: Record<InstructionObjectOrdinal, string> = {
  first: "แรก", second: "ที่สอง", third: "ที่สาม", fourth: "ที่สี่", fifth: "ที่ห้า"
};

export type ConditionCourseChange = "occurs" | "begins" | "returns" | "improves" | "not-improves";

export interface InstructionActionLocaleAdapter {
  locale: string;
  /** Wording that states a maximum covers all targets together. */
  collectiveDose?: RegExp;
  // A language can select its verb form from an already typed complement.
  selectLexicalRealization?(input: InstructionActionRealizationInput): InstructionActionRealizationInput;
  /** Select a registered noun under a local determiner. A lexical action
   * compound can already contain the noun at the end of its matched head. */
  qualifiedObjectNominal?(source: string, actionHead: string): {
    head: string; determiner: InstructionObjectDeterminer; incorporatedHeadLength?: number;
  } | undefined;
  /** Select which one of several is meant: "another dose", "the second tablet". */
  countedObjectNominal?(source: string): { head: string; determiner: InstructionObjectDeterminer } | undefined;
  realizeObjectDeterminer?(head: string, determiner: InstructionObjectDeterminer): string;
  /** License a direction qualifier as a separate complement of the action. */
  directionQualifier?(source: string): "bare" | "attributed" | undefined;
  render(realizer: MedicationInstructionActionRealizer, input: InstructionActionRealizationInput): string | undefined;
  renderNegated(input: InstructionActionRealizationInput, completeAction?: string): string;
  applyPositiveModality(text: string, frame: AdviceFrame, modalityText?: string): string;
  parseConditionPersistence(body: string): { body: string; persists: boolean };
  renderConditionBody(base: string, conditionForm: string | undefined, persists: boolean): string;
  /** A leading condition on what still persists after an event, where the plain
   * order would let the event be read with the action that follows. */
  frontedPersistence?(text: string, lead: string, timing: string): string | undefined;
  /** False suppresses authored source already covered by the selected condition translation. */
  renderConditionMeasurement?(condition: Extract<MedicationCondition, { kind: "measurement" }>,
    normalized?: string, preserveAuthoredWording?: boolean): string;
  parseConditionWorsening?(body: string): string | undefined;
  /** A finding that starts, comes back or changes, apart from its noun. */
  parseConditionCourse?(body: string): { body: string; change: ConditionCourseChange } | undefined;
  renderConditionCourse?(base: string, conditionForm: string | undefined, change: ConditionCourseChange): string;
  /** "dizziness while standing": the finding and the activity it accompanies. */
  parseConditionCircumstance?(body: string): { body: string; circumstance: string } | undefined;
  renderConditionCircumstance?(body: string, circumstance: string): string;
  renderConditionWorsening?(body: string): string;
  /** Selected symptom subject and its resolution, without assigning a composite code. */
  parseConditionResolution?(body: string): { subject: string; nominalSubject?: string; wording?: string } | undefined;
  renderConditionResolution?(body: string, selectedWording?: string): string;
  renderCountedAdviceSituation?(condition: AdviceArgument): string | undefined;
  joinConditionOperands?(operator: "all" | "any" | "not", operands: string[]): string;
  joinConditionLead(lead: string, body: string): string;
  conditionalContinuation(text: string, imperative: boolean, precedingText?: string): string;
  postposedCondition(text: string, precedingText?: string): string;
  /** Stock heads and verb coordination for a single shared prohibition. */
  sharedProhibition?: { head: RegExp; list(verbs: string[]): string };
  dependentNegation?: RegExp;
  durationRange?(low: string, high: string, source: string): string;
  sequenceSeparator(sharedGuard?: boolean): string;
  coordinatedAdviceSeparator?(moreSiblings?: boolean): string;
  continuationText(text: string, understood: boolean): string;
  withAuthoredDirections?(current: string, source: string): string;
  /** Recognize complete governed Time labels written without a word boundary. */
  governedTimeLabel?(text: string, concept: MedicationInstructionConceptDefinition): boolean;
  /** Return undefined to retain an explicit relation for an unrecognized Time. */
  directTime?(time: string, selected?: AdviceArgument, relation?: AdviceRelation, locale?: string): string | undefined;
  /** Recognize and render one complete raw site cadence. Decline to keep its supplied wording. */
  cadenceAdjunct?(text: string, locale: string): string | undefined;
  /** Language-specific aliases for a stock cadence wording (e.g. "a day" for "daily"). */
  cadenceAliases?(cadence: string): readonly string[];
  /** Wording for a typed meal qualification beside an authored clock. */
  mealInstruction?(events: readonly EventTiming[], defaultText: string): string | undefined;
  /** Language-owned completeness decision for an opaque nominal complement.
   * The graph retains responsibility for polarity, modality and source scope. */
  prefersAuthoredAction?(frame: AdviceFrame, locale: string,
    translateArgument: (argument: AdviceArgument, locale: string) => string): boolean;
  fallbackConceptDisplay?(display: string): string;
  removeAmountLinker?(text: string): string;
  hasContrastiveNominal?(text: string): boolean;
  composeAttributiveSite?(head: string, qualifiers: readonly string[], source: string): string;
  /** Realize registered nominal modifiers outside a translated anatomical head. */
  bodySiteNominalModifiers?(head: string, modifiers: readonly string[]): string;
  /** Registered wording for an already recognized anatomy; this does not admit input aliases. */
  bodySiteTranslation?(text: string, code?: string): string | undefined;
  bodySiteRestriction?(input: BodySiteRestrictionRealizationInput): string | undefined;
  bodySiteObject?(features: BodySiteFeatureStructure): string;
  /** Preserve the registered object's number when a compound verb consumes its nominal. */
  matchedSiteObject?(text: string, object: string): string;
  bodySiteDisplay?(features: BodySiteFeatureStructure): string;
  bodySiteLaterality?(text: string, laterality: "left" | "right" | "both"): string;
  bodySiteSpatialText?(relation: string, target: string, kind: "locative" | "modifier"): string;
}

function stopsOrWithholds(lemma: string): boolean {
  const action = getMedicationInstructionAction(lemma);
  return action?.semanticClass === "stop" || !!action?.argumentParserConfig?.medicationConditionEffect;
}

/** "Hold warfarin 3 days before surgery" with no surgery argument still needs its authored words. */
export function argumentsReachSourceEnd(frame: AdviceFrame): boolean {
  const source = frame.sourceText?.toLowerCase();
  if (!source) return true;
  const ends: number[] = [];
  for (const argument of frame.args) {
    // The frame copies its argument text from the source, so an argument saved without a span is still there.
    const at = argument.span ? 0 : source.lastIndexOf(argument.text.toLowerCase());
    if (at < 0 && argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme) return true;
    ends.push(argument.span?.end ?? (at < 0 ? -1 : frame.span.start + at + argument.text.length));
  }
  return Math.max(...ends) < 0 || frame.span.end - Math.max(...ends) <= 1;
}

/** A saved warning can contain a bare event even though the source qualifies it.
 * Preserve that wording if no argument owns the event's written offset. */
export function timeQualifiersRead(frame: AdviceFrame): boolean {
  if (!frame.sourceText) return true;
  if (frame.args.some(arg => arg.role === AdviceArgumentRole.Time) && !argumentsReachSourceEnd(frame)) return false;
  const duration = frame.args.find(arg => arg.role === AdviceArgumentRole.Duration);
  for (const arg of frame.args) {
    if ((arg.role !== AdviceArgumentRole.Time && arg.role !== AdviceArgumentRole.Activity) ||
        !arg.span || arg.quantity || (arg.relation !== AdviceRelation.Before && arg.relation !== AdviceRelation.After) ||
        duration?.relation === arg.relation) continue;
    // Only the gap after a separately represented duration can contain an
    // unclaimed measure. Its own governor can differ from the event's.
    const start = duration?.span && duration.span.end <= arg.span.start ? duration.span.end : frame.span.start;
    const lead = frame.sourceText.slice(start - frame.span.start, arg.span.start - frame.span.start);
    const context = suppliedTimeContext(lead, inferMedicationLocale(lead, "en"));
    const end = context.limit - 1;
    if (end < 1 || resolveActionRelationSurface(normalizeTokenLower(context.tokens[end])) !== arg.relation) continue;
    // Inspect only the measure adjacent to the governor. Numbers in a
    // medication name or dose earlier in the sentence are unrelated.
    if (mapIntervalUnit(normalizeTokenLower(context.tokens[end - 1])) ||
        clinicalDurationAt(context, end - 1)?.end === end) return false;
  }
  return true;
}

/** Registered objects such as the breath or a bottle retain their physical hold verb.
 * An unknown name is withheld only when the hold is placed around an event;
 * "for 1 hour" can also keep gauze or pressure in place. */
function withholdsNamedMedicine(frame: AdviceFrame): boolean {
  let medicine = false;
  for (const argument of frame.args) {
    if (argument.role === AdviceArgumentRole.Time || argument.role === AdviceArgumentRole.Activity ||
        argument.role === AdviceArgumentRole.Duration || argument.role === AdviceArgumentRole.Condition ||
        argument.role === AdviceArgumentRole.Result && argument.relation === AdviceRelation.Until) continue;
    if (argument.role !== AdviceArgumentRole.Object || argument.conceptId || argument.quantity) return false;
    medicine = true;
  }
  return medicine && !frame.args.some(argument => argument.role === AdviceArgumentRole.Duration && argument.relation === AdviceRelation.For) &&
    frame.args.some(argument => argument.relation === AdviceRelation.Before || argument.relation === AdviceRelation.After);
}

/** Rendering and audit share the registered measurement-name lookup. */
export function localizedMedicationMeasurementName(
  name: string, words?: Pick<CourseLanguage, "measurementName" | "lookupMeasurementName">
): string | undefined {
  const key = name.toLowerCase();
  const translated = words?.measurementName(key);
  return translated === key && words?.lookupMeasurementName && words.lookupMeasurementName(key) === undefined
    ? undefined : translated;
}

/** "SBP below 90 mmHg" says no more than the typed "SBP < 90 mmHg", in any unit. */
function restatesMeasurement(authored: string, condition: Extract<MedicationCondition, { kind: "measurement" }>): boolean {
  const lexicon = medicationConditionLexicalFeatures(inferMedicationLocale(authored));
  if (isCompleteMeasurementComparison(authored, condition, lexicon)) return true;
  // A unit outside the registered grammar still matches when it is spelled the same.
  const unit = condition.unit;
  return Boolean(unit && authored.endsWith(" " + unit) &&
    isCompleteMeasurementComparison(authored.slice(0, -unit.length - 1), { ...condition, unit: undefined }, lexicon));
}

/** The one decision that authored measurement wording adds to the live
 * comparison, shared by rendering, audit and agreement. Posture and other
 * qualifiers are additions; the same comparison in other words is not. */
export function retainedMedicationMeasurementWording(
  condition: Extract<MedicationCondition, { kind: "measurement" }>, comparison: string
): string | undefined {
  const authored = condition.text?.trim();
  if (!authored || isMeasurementName(authored, condition.name)) return undefined;
  const wording = authored.toLowerCase();
  const canonical = condition.name + measurementComparisonSuffix(condition);
  return wording === comparison.toLowerCase() || wording === canonical.toLowerCase() ||
    restatesMeasurement(authored, condition) ? undefined : authored;
}

/** An explicitly translated observation can supply the name in the stock
 * comparison. An installed whole-measurement renderer keeps its own input. */
export function usesStockMeasurementComparison(adapter: InstructionActionLocaleAdapter): boolean {
  const renderer = adapter.renderConditionMeasurement;
  return !renderer || renderer === EN_ADAPTER.renderConditionMeasurement || renderer === TH_ADAPTER.renderConditionMeasurement;
}

export function measurementComparisonSuffix(condition: Extract<MedicationCondition, { kind: "measurement" }>): string {
  const operator = { gt: ">", ge: ">=", lt: "<", le: "<=", eq: "=", ne: "!=" }[condition.operation];
  return " " + operator + " " + condition.value + (condition.unit ? " " + condition.unit : "");
}

/** A typed measurement supplies its live operator, value and unit. The
 * language provider owns only the registered observation name. */
export function realizeMedicationMeasurement(
  condition: Extract<MedicationCondition, { kind: "measurement" }>,
  words?: Pick<CourseLanguage, "measurementName" | "lookupMeasurementName">,
  preserveAuthoredWording = false,
  normalized?: string
): string {
  const comparison = (localizedMedicationMeasurementName(condition.name, words) ?? condition.name) +
    measurementComparisonSuffix(condition);
  const authored = preserveAuthoredWording && retainedMedicationMeasurementWording(condition, comparison);
  return authored ? comparison + " (" + authored + ")" : comparison;
}

function temporalInstructionLabel(text: string): string {
  return text.trim().replace(/[.!?。]+$/u, "").trim();
}

/** A complete registered governor can introduce the same selected Time head.
 * The whole remaining nominal must match; additional authored qualifiers stay intact. */
function isRegisteredTemporalInstructionText(
  text: string, concept: MedicationInstructionConceptDefinition, locale: string
): boolean {
  const label = temporalInstructionLabel(text);
  const exact = resolveMedicationInstructionConcept(label);
  return exact ? exact === concept : isGovernedTemporalInstructionText(label, concept, locale);
}

function isGovernedTemporalInstructionText(
  text: string, concept: MedicationInstructionConceptDefinition, locale: string
): boolean {
  const source = text.trim(), boundary = source.search(/\s/u);
  if (boundary < 0) {
    const selected = getInstructionActionLocaleAdapter(locale);
    if (selected.governedTimeLabel?.(source, concept)) return true;
    const language = inferMedicationLocale(source);
    if (!language) return false;
    const original = getInstructionActionLocaleAdapter(language);
    return original !== selected && !!original.governedTimeLabel?.(source, concept);
  }
  const relation = resolveActionRelationSurfaceByGrammarFeature(source.slice(0, boundary), "timeComplement");
  return relation !== undefined && (resolveMedicationInstructionConcept(source) === concept ||
    relationHasGrammarFeature(relation, "directTimeRealization") &&
    resolveMedicationInstructionConcept(source.slice(boundary).trim()) === concept);
}

/** Sentence punctuation does not make a whole selected Time label a different
 * phrase. Internal punctuation and every lexical qualifier remain significant. */
function sameCompleteTemporalInstructionLabel(text: string, display: string): boolean {
  const selected = temporalInstructionLabel(text);
  return Boolean(selected) && selected === temporalInstructionLabel(display);
}

/** A translated Coding labels its own display, never a separate direction. */
export function selectedInstructionTranslation(instruction: CanonicalAdditionalInstructionExpr, locale: string,
    definition?: ReturnType<typeof import("./advice").findAdditionalInstructionDefinitionByCoding>): string | undefined {
  const selected = localizedValue(instruction.i18n, locale);
  if (selected) return selected;
  if (definition && instruction.i18n && !instruction.text?.trim()) {
    for (const language in instruction.i18n) {
      const label = instruction.i18n[language]?.trim();
      if (label && label !== definition.text && label !== definition.coding?.display &&
          label !== localizedValue(definition.i18n, language)) return label;
    }
  }
  return (!instruction.text?.trim() || instruction.text === instruction.coding?.display
      ? localizedValue(instruction.coding?.i18n, locale) : undefined);
}

/** A primitive-only direction may be the only available clinical wording. */
export function retainedInstructionWording(instruction: CanonicalAdditionalInstructionExpr): string | undefined {
  const labels = instruction.i18n ?? (!instruction.coding?.display?.trim() ? instruction.coding?.i18n : undefined);
  if (labels && !instruction.text?.trim() && !instruction.frames?.length) {
    for (const locale of Object.keys(labels)) {
      const text = labels[locale]?.trim();
      if (text) return text;
    }
  }
  return undefined;
}

/** A registered Time qualifier joins the administration's existing timing
 * phrase. Unknown authored instructions retain their separate source row. */
export function localizedTemporalInstruction(
  instruction: CanonicalAdditionalInstructionExpr, locale: string
): { text: string; placement: "inline" | "independent" } | undefined {
  const coding = instruction.coding;
  if (!coding?.code || !coding.system) return undefined;
  const concept = getMedicationInstructionConcept(coding.code, coding.system);
  if (concept?.role !== AdviceArgumentRole.Time) return undefined;
  const selectedWording = localizedValue(instruction.i18n, locale) ??
    (instruction.text === undefined || instruction.text === coding.display ||
      coding.display !== undefined && sameCompleteTemporalInstructionLabel(instruction.text, coding.display)
      ? localizedValue(coding.i18n, locale) : undefined);
  let suppliedText = instruction.text ?? coding.display;
  // A head-only label never covers a qualified Coding or translated label.
  const headOnly = (label: string, language = inferMedicationLocale(label) ?? locale) =>
    isRegisteredTemporalInstructionText(label, concept, language);
  if (!suppliedText || headOnly(suppliedText)) {
    if (coding.display && !headOnly(coding.display)) suppliedText = coding.display;
    else for (const labels of [instruction.i18n, coding.i18n]) if (labels) for (const language in labels) {
      const label = labels[language];
      if (label && (!suppliedText || headOnly(suppliedText)) && !headOnly(label, language)) suppliedText = label;
    }
  }
  // A concept identifies the time head, not every authored qualification.
  // Keep complete supplied wording when exact registered wording does not cover it.
  if (selectedWording && resolveMedicationInstructionConcept(selectedWording) !== concept) {
    // An already governed head is complete wording only when the source has
    // no further qualification; keep its governor without realizing it twice.
    const selectedHead = isRegisteredTemporalInstructionText(selectedWording, concept, locale);
    if (suppliedText && selectedHead && !isRegisteredTemporalInstructionText(suppliedText, concept, locale))
      return { text: suppliedText, placement: "independent" };
    return { text: selectedWording, placement: selectedHead ? "inline" : "independent" };
  }
  if (suppliedText && !isRegisteredTemporalInstructionText(suppliedText, concept, locale))
    return { text: suppliedText, placement: "independent" };
  const argument = argumentFromConceptDefinition(concept, instruction.text ?? concept.display);
  const time = selectedWording ?? localizedValue(argument.i18n, locale);
  const text = time && (isGovernedTemporalInstructionText(time, concept, locale) ? time
    : getInstructionActionLocaleAdapter(locale).directTime?.(time, argument, undefined, locale));
  return text ? { text, placement: "inline" } : undefined;
}

const ADAPTERS = new Map<string, InstructionActionLocaleAdapter>();
/** Check the callbacks used to resolve anatomy and coded labels. Translation
 * of an already selected site runs separately at display time. */
export let hasCustomSiteWording = false;

export function registerInstructionActionLocaleAdapter(adapter: InstructionActionLocaleAdapter): void {
  const locale = baseLanguageTag(adapter.locale) ?? adapter.locale.toLowerCase();
  // Wording replacements retain omitted optional language capabilities.
  ADAPTERS.set(locale, { ...ADAPTERS.get(locale), ...adapter, locale });
  hasCustomSiteWording = false;
  for (const current of ADAPTERS.values()) {
    const stock = current.locale === EN_ADAPTER.locale ? EN_ADAPTER
      : current.locale === TH_ADAPTER.locale ? TH_ADAPTER : undefined;
    if (!stock || current.bodySiteObject !== stock.bodySiteObject ||
        current.bodySiteDisplay !== stock.bodySiteDisplay ||
        current.bodySiteLaterality !== stock.bodySiteLaterality ||
        current.bodySiteSpatialText !== stock.bodySiteSpatialText ||
        current.bodySiteNominalModifiers !== stock.bodySiteNominalModifiers ||
        current.bodySiteRestriction !== stock.bodySiteRestriction ||
        current.composeAttributiveSite !== stock.composeAttributiveSite) {
      hasCustomSiteWording = true;
      break;
    }
  }
}

export function registeredInstructionActionLocaleAdapters(): IterableIterator<InstructionActionLocaleAdapter> {
  return ADAPTERS.values();
}

export function getInstructionActionLocaleAdapter(locale: string): InstructionActionLocaleAdapter {
  // Standard calls already carry a normalized language key. Avoid regex/tag
  // normalization when the registered locale is an exact match; region and
  // mixed-case fallback semantics remain unchanged for other callers.
  const exact=ADAPTERS.get(locale);
  if(exact)return exact;
  const key=baseLanguageTag(locale)??locale.toLowerCase();
  return ADAPTERS.get(key)??ADAPTERS.get("en")!;
}

/** A display override alone does not replace registered bilateral wording. */
export function hasStockEnglishBodySiteLaterality(
  wording: Pick<InstructionActionLocaleAdapter, "bodySiteLaterality">
): boolean {
  return wording.bodySiteLaterality === EN_ADAPTER.bodySiteLaterality;
}

function lowerInitial(value: string): string {
  return value ? value.charAt(0).toLowerCase() + value.slice(1) : value;
}

function oralTakeEvidence(frame: AdviceFrame, definition: MedicationInstructionActionDefinition, locale: string): boolean {
  const route = routeCodeFromCodings(frame.predicate.codings);
  if (route !== undefined) return route === RouteCode["Oral route"];
  // A meal or vehicle restriction names no route: a sublingual dose may
  // equally forbid water. Only coding or the action's own wording does.
  if (definition.verbRouteHint !== RouteCode["Oral route"]) return false;
  const source = frame.sourceText.trim();
  if (!source || !definition.dualUseActivityAliases?.length) return false;
  return definition.dualUseActivityAliases.some(head => {
    const start = source.indexOf(head);
    return start === 0 || start > 0 && instructionDirectivePrefixCoversSource(
      source.slice(0, start + head.length), [head], frame, inferMedicationLocale(source) ?? locale);
  });
}

/** Only stock action wording belongs to the inherited English casing rules. */
export function hasSelectedActionWording(frame: AdviceFrame, locale: string): boolean {
  const definition = getMedicationInstructionAction(frame.predicate.lemma);
  const selected = localizedValue(frame.predicate.i18n, locale);
  return selected !== undefined
    ? selected !== localizedValue(definition?.i18n, locale)
    : frame.predicate.display !== undefined && frame.predicate.display !== definition?.display;
}

/** Route belongs to the selected alias, not to the generic operation. */
function oralDouble(input: InstructionActionRealizationInput): boolean {
  return input.definition?.code === "double" && !hasSelectedActionWording(input.frame, input.locale) &&
    !!input.frame.predicate.semanticComponents?.some(component => component.role === "technique" &&
      routeCodeFromCodings([component.coding]) === RouteCode["Oral route"]);
}

function stockObjectHead(input: InstructionActionRealizationInput, heads: Readonly<Record<string, string>>): string | undefined {
  const definition = input.definition;
  if (!definition) return undefined;
  if (definition.code === "eat-food") {
    // A food object already supplies the noun in the stock intransitive label.
    if (!input.substance && !input.theme) return undefined;
  } else if (!input.selectedObject || !input.theme) return undefined;
  const head = heads[definition.code];
  return head && input.label === (localizedValue(definition.i18n, input.locale) ?? definition.display) ? head : undefined;
}

const EN_EXPLICIT_OBJECT_HEADS: Readonly<Record<string, string>> = { consult: "Consult", "eat-food": "Eat" };
const NON_MEDICATION_WITHHELD: ReadonlySet<string> = new Set(["breakfast-meal", "lunch-meal", "dinner-meal", "food", "meal", "salt"]);
const TH_EXPLICIT_OBJECT_HEADS: Readonly<Record<string, string>> = { consult: "ปรึกษา", "eat-food": "รับประทาน" };

function suppressSite(input: InstructionActionRealizationInput): boolean {
  const arg = input.frame.args.find((candidate) => candidate.role === AdviceArgumentRole.Site);
  if (!arg?.conceptId ||
    (medicationInstructionActionLocaleRealizerConfig(input.realizerConfig, input.locale)
      ?.suppressSiteConcepts?.indexOf(arg.conceptId) ?? -1) === -1) return false;
  // A generic anatomy identity does not erase a more specific supplied label.
  const bare = DEFAULT_BODY_SITE_SNOMED[arg.conceptId];
  const authored = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(arg.text)];
  const bareLabel = localizedValue(bare?.i18n, input.locale) ?? bare?.text;
  return Boolean(bare && authored?.text === bare.text && bareLabel && input.site &&
    normalizeBodySiteKey(input.site) === normalizeBodySiteKey(bareLabel));
}

function suppressActivity(input: InstructionActionRealizationInput): boolean {
  const arg = input.frame.args.find((candidate) => candidate.role === AdviceArgumentRole.Activity);
  return Boolean(arg?.conceptId &&
    (medicationInstructionActionLocaleRealizerConfig(input.realizerConfig, input.locale)
      ?.suppressActivityConcepts?.indexOf(arg.conceptId) ?? -1) !== -1);
}

export function instructionActionDefinitionForRealization(frame: AdviceFrame): MedicationInstructionActionDefinition | undefined {
  const fallback = getMedicationInstructionAction(frame.predicate.lemma);
  // A persisted custom realizer owns its attachment and configuration.
  // Without that override, recognized identity owns valence independently
  // of the author's display wording.
  return !frame.predicate.realizer || !frame.predicate.display ||
    frame.predicate.display === fallback?.display ? fallback : undefined;
}

/** The selected valence determines which daughter owns the frame relation. */
export function instructionFrameRelationOwnsTemporalArgument(frame: AdviceFrame, arg: AdviceArgument): boolean {
  if (!frame.relation) return false;
  const realizer = frame.predicate.realizer ?? instructionActionDefinitionForRealization(frame)?.realizer;
  if (realizer === "site-relation" && relationHasGrammarFeature(frame.relation, "rinseTimeComplement")) {
    return (arg.role === AdviceArgumentRole.Time || arg.role === AdviceArgumentRole.Activity) &&
      (!arg.relation || arg.relation === frame.relation);
  }
  return arg.role === AdviceArgumentRole.Time && (!arg.relation || arg.relation === frame.relation) &&
    relationHasGrammarFeature(frame.relation, "timeComplement");
}

/** Resolve Site attachment before locale realization or Time consumption. */
export function instructionFrameSiteRelation(frame: AdviceFrame, site?: AdviceArgument): AdviceRelation | undefined {
  const target = site ?? frame.args.find(arg => arg.role === AdviceArgumentRole.Site);
  const relation = target?.relation ?? frame.relation;
  if (!relation || !relationHasSemanticClass(relation, "locative")) return undefined;
  if (!target?.relation) {
    let explicitTemporalOwner = false;
    for (const arg of frame.args) {
      // An explicitly governed vehicle owns this relation, not the direct target.
      if (arg.role === AdviceArgumentRole.Material && arg.relation === relation) return undefined;
      if (!instructionFrameRelationOwnsTemporalArgument(frame, arg)) continue;
      if (!target || !arg.relation) return undefined;
      explicitTemporalOwner = true;
    }
    if (explicitTemporalOwner) {
      // A separate direct nominal proves that the Site is locative. A Site
      // alone is the direct target, so the temporal owner keeps the relation.
      const nominal = frame.args.find(arg => arg.role === AdviceArgumentRole.Theme) ??
        frame.args.find(arg => arg.role === AdviceArgumentRole.Object);
      if (!nominal || nominal.relation) return undefined;
    }
  }
  return relation;
}

export function instructionSiteRelation(
  input: InstructionActionRealizationInput, site?: AdviceArgument
): string | undefined {
  const relation = instructionFrameSiteRelation(input.frame, site);
  return relation ? localizeAdviceRelation(relation, input.locale) ?? relation : undefined;
}

/** "1 g from 2 g cream": two different amounts are a dose and what it is taken from. */
function measuredSource(input: InstructionActionRealizationInput): string | undefined {
  const dose = input.frame.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity;
  const supply = input.frame.args.find(arg => arg.role === AdviceArgumentRole.Theme)?.quantity;
  if (!input.amount || dose?.value === undefined || supply?.value === undefined ||
      dose.value === supply.value && dose.unit === supply.unit) return undefined;
  const language = baseLanguageTag(input.locale);
  return language === "th" ? "จาก" : language === "en" ? "from" : undefined;
}

/** "Press gauze on the wound": a material without a preposition is the object itself. */
function heldMaterial(c: InstructionActionRealizationInput): string | undefined {
  const material = c.frame.args.find(arg => arg.role === AdviceArgumentRole.Material && !arg.relation && !arg.quantity);
  return material && !c.theme ? c.translateArgumentConcept(material) : undefined;
}

function siteRelationObject(input: InstructionActionRealizationInput): string | undefined {
  // The producer selects the first daughter of each role; a later companion
  // must not erase an earlier target with the same role. Theme is preselected.
  const selectedSite = input.frame.args.find(arg => arg.role === AdviceArgumentRole.Site);
  const selectedContainer = input.frame.args.find(arg => arg.role === AdviceArgumentRole.Container);
  const site = relationHasSemanticClass(selectedSite?.relation, "accompaniment") ? undefined : input.site;
  const container = relationHasSemanticClass(selectedContainer?.relation, "accompaniment") ? undefined : input.container;
  if (input.theme && container && selectedContainer?.relation &&
      relationHasSemanticClass(selectedContainer.relation, "locative")) {
    const object = site
      ? joinLocalizedTokens(input.locale, [input.theme, instructionSiteRelation(input), site]) : input.theme;
    return joinLocalizedTokens(input.locale, [object,
      localizeAdviceRelation(selectedContainer.relation, input.locale) ?? selectedContainer.relation, container]);
  }
  if (input.theme && site) {
    // "Apply cream left knee" leaves the place without its preposition.
    const placed = instructionSiteRelation(input) ?? (input.frame.predicate.semanticClass === "application"
      ? baseLanguageTag(input.locale) === "th" ? "บริเวณ" : baseLanguageTag(input.locale) === "en" ? "to" : undefined
      : undefined);
    return joinLocalizedTokens(input.locale, [measuredSource(input), input.theme, placed, site]);
  }
  const object = site ?? input.theme ?? container;
  return object ? joinLocalizedTokens(input.locale, [instructionSiteRelation(input), object]) : undefined;
}

function relationForSite(input: InstructionActionRealizationInput): AdviceRelation {
  return input.frame.relation ??
    getUniqueAdviceRelationByGrammarFeature("defaultSiteRelation") ??
    (() => { throw new Error("Missing declarative default site relation"); })();
}

function siteRelationActivity(input: InstructionActionRealizationInput): string | undefined {
  if (!input.activity) return undefined;
  const activity = input.frame.args.find(arg => arg.role === AdviceArgumentRole.Activity);
  // Explicit accompaniment belongs to the selected argument, not the head
  // Time relation, and is already emitted with the other companions.
  if (relationHasSemanticClass(activity?.relation, "accompaniment")) return undefined;
  const relation = activity?.relation ?? relationForSite(input);
  const profile = getAdviceRelationDefinition(relation)?.grammar.timeRealizationProfile ?? "default";
  return joinLocalizedTokens(input.locale, [localizeAdviceRelation(relation, input.locale, profile) ?? relation, input.activity]);
}

/** Keep the selected nominal and its attachment together, independently of Time. */
function accompanimentContent(
  c: InstructionActionRealizationInput, includeMaterials = false
): Array<{ text: string; relation: AdviceRelation }> {
  const contents: Array<{ text: string; relation: AdviceRelation }> = [];
  let firstMaterial = true;
  for (const arg of c.frame.args) {
    if (arg === c.selectedObject) continue;
    const material = includeMaterials && arg.role === AdviceArgumentRole.Material;
    if (!material && arg.role !== AdviceArgumentRole.Substance &&
        (arg.role === AdviceArgumentRole.Time || !relationHasSemanticClass(arg.relation, "accompaniment"))) continue;
    const relation = material ? instructionFrameMaterialRelation(c.frame, arg)
      : arg.relation ?? (relationHasSemanticClass(c.frame.relation, "accompaniment")
        ? c.frame.relation! : AdviceRelation.With);
    let text: string;
    // Keep the selected first Material's existing wording; additional complete
    // daughters use the same quantity/nominal owner as other accompaniments.
    if (material && firstMaterial && c.material !== undefined) text = c.material;
    else {
      const content = instructionCompanionContent(c, arg);
      text = joinMeasuredNominal(c.locale, content.amount, content.text, arg.quantity?.unit);
    }
    if (material) firstMaterial = false;
    contents.push({ text, relation });
  }
  return contents;
}

function renderEnglishAccompaniment(c: InstructionActionRealizationInput, includeMaterials = false): string {
  let text = "";
  for (const content of accompanimentContent(c, includeMaterials)) if (content.text)
    text += ` ${localizeAdviceRelation(content.relation, c.locale, "complement") ?? content.relation} ${content.text}`;
  return text;
}

function thaiAccompanimentRelation(relation: AdviceRelation, locale: string): string {
  return relation === AdviceRelation.With ? "ด้วย"
    : relation === AdviceRelation.Without ? "โดยไม่ใช้"
      : localizeAdviceRelation(relation, locale, "complement") ?? relation;
}

/** The selected material owns its attachment independently of other complements. */
export function instructionFrameMaterialRelation(frame: AdviceFrame, material?: AdviceArgument): AdviceRelation {
  return (material ?? frame.args.find(arg => arg.role === AdviceArgumentRole.Material))?.relation ??
    (relationHasSemanticClass(frame.relation, "accompaniment") ? frame.relation! : AdviceRelation.With);
}

function renderThaiAccompaniment(c: InstructionActionRealizationInput, includeMaterials = false): string {
  let text = "";
  for (const content of accompanimentContent(c, includeMaterials)) {
    if (!content.text) continue;
    text = thaiText`${text}${thaiAccompanimentRelation(content.relation, c.locale)}${content.text}`;
  }
  return text;
}

/** Preserve both typed participants of a negated relational action. */
function negatedAttachmentArguments(c: InstructionActionRealizationInput): {
  theme?: string; target?: string;
} {
  // The shared action selector accepts Object or Theme as the primary
  // nominal. Its separate typed Site remains the attachment target.
  const applied = c.theme ?? c.material;
  if (applied && c.site) return { theme: applied, target: c.site };
  const theme = c.frame.args.find(arg => arg.role === AdviceArgumentRole.Theme);
  const target = theme && c.frame.args.find(arg =>
    arg !== theme && (arg.role === AdviceArgumentRole.Site || arg.role === AdviceArgumentRole.Object)
  );
  return theme && target
    ? { theme: c.translateArgumentConcept(theme), target: c.translateArgumentConcept(target) }
    : { target: c.site ?? c.theme ?? c.substance ?? c.material };
}

/** In "do not take between meals", meals say when, not what. Without the
 * relation the sentence would prohibit the meal. */
function thaiRelatedOccasion(c: InstructionActionRealizationInput): { object?: string; phrase: string } | undefined {
  const { relation } = c.frame;
  if (!relation || relation !== AdviceRelation.During && !relationHasSemanticClass(relation, "interval")) return undefined;
  const nominals = c.frame.args.filter(arg => !arg.relation && (arg.role === AdviceArgumentRole.Substance ||
    arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme || arg.role === AdviceArgumentRole.Material));
  const target = nominals.find(arg => arg.conceptId === "food") ?? nominals[nominals.length - 1];
  if (!target) return undefined;
  const other = nominals.find(arg => arg !== target);
  const name = target.conceptId === "food" ? "มื้ออาหาร" : c.translateArgumentConcept(target);
  return { object: other ? c.translateArgumentConcept(other) : c.site,
    phrase: thaiText`${localizeAdviceRelation(relation, c.locale) ?? relation}${name}` };
}

/** "Dissolve 1 tablet on the tongue": the place is neither the medicine nor its liquid. */
function placedOnSite(c: InstructionActionRealizationInput, lead: string): string {
  const site = c.frame.args.find(arg => arg.role === AdviceArgumentRole.Site && arg.relation &&
    relationHasSemanticClass(arg.relation, "locative"));
  if (!site?.relation || !c.site) return "";
  const relation = localizeAdviceRelation(site.relation, c.locale) ?? site.relation;
  return lead ? `${lead}${relation} ${/[\u0E00-\u0E7F]/u.test(site.text) ? c.site : site.text}` : thaiText`${relation}${c.site}`;
}

const EN_NEGATED_MODALITY_PREFIX: Partial<Record<AdviceModality, string>> = {
  [AdviceModality.May]: "May not ", [AdviceModality.Can]: "Cannot ",
  [AdviceModality.Might]: "Might not ", [AdviceModality.Could]: "Could not ",
  [AdviceModality.Should]: "Should not ", [AdviceModality.Must]: "Must not ", [AdviceModality.Need]: "Need not "
};
export const EN_POSITIVE_MODALITY_PREFIX: Partial<Record<AdviceModality, string>> = {
  [AdviceModality.May]: "May ", [AdviceModality.Can]: "Can ",
  [AdviceModality.Might]: "Might ", [AdviceModality.Could]: "Could ",
  [AdviceModality.Should]: "Should ", [AdviceModality.Must]: "Must ", [AdviceModality.Need]: "Need to "
};

// A selected clock choice can retain an opaque suffix. Its complete leading
// clock owns the preposition; the remaining Time wording stays intact.
const CLOCK_ARGUMENT = /^[0-9]{1,2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?(?:$|\s)/;

function suppliedLexicalTokens(label: string, locale: string, timeLabel = false) {
  const tokens: LexToken[] = [];
  for (const token of scanSurfaceTokens(label)) {
    if (timeLabel && token.kind === SurfaceTokenKind.Text) {
      // The ordinary token owner retains the source extent while folding a
      // slash fraction and its existing compact unit daughters.
      pushTextToken(tokens, token, label);
      continue;
    }
    const classified = classifyLexKind(token.original);
    tokens.push({ original: token.original, lower: token.lower, index: token.index,
      kind: token.kind === SurfaceTokenKind.Punctuation ? LexKind.Punctuation
        : token.kind === SurfaceTokenKind.Separator ? LexKind.Separator : classified.kind,
      value: classified.value, low: classified.low, high: classified.high,
      sourceStart: token.start, sourceEnd: token.end, surfaceIndices: [token.index], sourceText: token.original });
  }
  if (timeLabel) for (let index = 0; index < tokens.length; index++) tokens[index].index = index;
  return applyLocaleLexicon(tokens, label, locale);
}

function suppliedTimeContext(label: string, locale: string) {
  const tokens = suppliedLexicalTokens(label, locale, true);
  let suffixEnd = 0;
  for (let index = 0; index < tokens.length; index++) {
    const length = tokens[index].clockSuffixLength;
    if (length && index + length <= tokens.length) suffixEnd = Math.max(suffixEnd, index + length);
  }
  let limit = tokens.length;
  // A provider-selected suffix owns its punctuation; later sentence
  // punctuation still lies outside the semantic Time.
  while (limit > suffixEnd && (tokens[limit - 1].kind === LexKind.Punctuation ||
      tokens[limit - 1].kind === LexKind.Separator)) limit--;
  return { tokens, limit };
}

/** Cover one leading gap using its eligible registered action-head boundaries. */
export function instructionDirectivePrefixCoversSource(
  source: string, heads: readonly string[], frame: AdviceFrame, locale: string
): boolean {
  const matchingHeadStart = (head: string): number | undefined => {
    const suffix = head.trim();
    return suffix.length > 0 &&
      source.slice(-suffix.length).toLowerCase() === suffix.toLowerCase()
      ? source.length - suffix.length : undefined;
  };
  if (!heads.some(head => matchingHeadStart(head) !== undefined)) return false;
  const tokens = suppliedLexicalTokens(source, locale);
  return ACTION_DIRECTIVE_PREFIXES.some(prefix => {
    const headStart = tokens[prefix.parts.length]?.sourceStart;
    // These prefixes need a separate boundary or complement constituent.
    if (prefix.requiresDirectiveBoundary || prefix.complement ||
        prefix.polarity !== frame.polarity || prefix.modality !== frame.modality ||
        headStart === undefined ||
        !heads.some(head => matchingHeadStart(head) === headStart)) return false;
    let end = 0;
    return prefix.parts.every((part, index) => {
      const token = tokens[index];
      if ((token.canonical ?? token.lower) !== part ||
          token.sourceStart === undefined || token.sourceEnd === undefined || token.sourceEnd > headStart ||
          source.slice(end, token.sourceStart).trim()) return false;
      end = token.sourceEnd;
      return true;
    }) && !source.slice(end, headStart).trim();
  });
}

/** A restriction can introduce a qualified anchor. Leave the modifier in
 * the original label and validate the complete complement after it. */
function timeQualifierStart(tokens: readonly LexToken[], start: number, limit: number): number {
  return start + 1 < limit && lexicalClasses.treatmentPeriodRestrictors.indexOf(normalizeTokenLower(tokens[start])) >= 0
    ? start + 1 : start;
}

type SuppliedCadenceEvidence = { frequency: number; period: number; periodMax?: number; unit: string };

/** The complete qualifier is licensed by the existing lexical vocabulary.
 * Numeric recurrence evidence also lets translated labels prove equal scope;
 * a bare true result licenses wording without asserting that equivalence. */
function suppliedCadenceQualifier(
  tokens: readonly LexToken[], start: number, limit: number, lead: string
): SuppliedCadenceEvidence | true | undefined {
  if (start + 1 === limit) {
    const adverb = FREQUENCY_ADVERB_UNITS_DATA.get(lead);
    if (adverb) return { frequency: 1, period: 1, unit: mapPeriodUnitLabel(adverb)! };
    if (weeklyWeekdayFromSurface(lead)) return true;
    const interval = compactIntervalParts(lead), unit = interval && mapIntervalUnit(interval.unitSurface);
    return interval && unit ? { frequency: 1, period: interval.period, periodMax: interval.periodMax, unit } : undefined;
  }
  if (hasDayOfWeekMeaning(tokens[start]) || WEEKDAY_ARGUMENTS.has(lead))
    return suppliedWeekdayList(tokens, start, limit);
  if (!EVERY_INTERVAL_TOKENS_DATA.has(lead)) {
    // Only a complete registered frequency phrase can extend this label.
    // Recognition of the label does not construct or select a schedule.
    let cursor = start + 1, count = FREQUENCY_SIMPLE_WORDS_DATA[lead];
    if (!count) {
      const token = tokens[start];
      count = token.kind === LexKind.Number ? token.value! : FREQUENCY_NUMBER_WORDS_DATA[lead];
      if (!count || count < 0 || cursor >= limit ||
          !FREQUENCY_TIMES_WORDS_DATA.has(normalizeTokenLower(tokens[cursor++]))) return undefined;
    }
    if (cursor + 2 === limit && FREQUENCY_CONNECTOR_WORDS_DATA.has(normalizeTokenLower(tokens[cursor]))) cursor++;
    if (cursor + 1 !== limit) return undefined;
    const surface = normalizeTokenLower(tokens[cursor]), adverb = FREQUENCY_ADVERB_UNITS_DATA.get(surface);
    const unit = adverb ? mapPeriodUnitLabel(adverb) : mapIntervalUnit(surface);
    return unit ? { frequency: count, period: 1, unit } : undefined;
  }
  // Consume the entire qualifier so a later instruction stays independent.
  const singleUnit = start + 2 === limit && mapIntervalUnit(normalizeTokenLower(tokens[start + 1]));
  if (singleUnit) return { frequency: 1, period: 1, unit: singleUnit };
  const alternate = ALTERNATE_INTERVAL_QUANTITIES.has(normalizeTokenLower(tokens[start + 1]));
  const alternateUnit = start + 3 === limit && alternate && mapIntervalUnit(normalizeTokenLower(tokens[start + 2]));
  if (alternateUnit) return { frequency: 1, period: 2, unit: alternateUnit };
  if (start + 2 < limit) {
    const duration = clinicalDurationAt({ tokens, limit }, start + 1, true);
    if (duration?.end === limit) return duration.comparator ? true
      : { frequency: 1, period: duration.value, periodMax: duration.maximum, unit: duration.unit };
  }
  // A complete weekday list retains its own ordered connective wording.
  return suppliedWeekdayList(tokens, start + (alternate ? 2 : 1), limit);
}

function suppliedWeekdayList(tokens: readonly LexToken[], start: number, limit: number): true | undefined {
  for (let cursor = start; cursor < limit;) {
    const day = tokens[cursor++];
    if (!hasDayOfWeekMeaning(day) && !WEEKDAY_ARGUMENTS.has(normalizeTokenLower(day))) return undefined;
    if (cursor === limit) return true;
    // "Monday through Friday" is one daughter of the same list.
    if (cursor + 1 < limit && DAY_RANGE_CONNECTORS.has(normalizeTokenLower(tokens[cursor]))) { cursor++; continue; }
    const comma = tokens[cursor].original === ",";
    if (comma) cursor++;
    if (cursor < limit && ACTION_COORDINATION_CONNECTORS.has(normalizeTokenLower(tokens[cursor]))) cursor++;
    else if (!comma) return undefined;
  }
  return undefined;
}

/** A complete cadence and its following registered place/accompaniment
 * qualify the same supplied anchor. This only establishes label coverage;
 * it neither creates a schedule nor changes the selected measured lead. */
function suppliedTimeAnchorQualifier(
  tokens: readonly LexToken[], start: number, limit: number, lead: string
): boolean {
  let qualified = CALENDAR_EXCLUSION_TOKENS.has(lead) || tokens[start - 1]?.lower === "(" && tokens[limit]?.lower === ")" ||
    !!suppliedCadenceQualifier(tokens, start, limit, lead);
  for (let boundary = start; !qualified && boundary + 1 < limit; boundary++) {
    const relation = resolveActionRelationSurface(normalizeTokenLower(tokens[boundary]));
    if (!CALENDAR_EXCLUSION_TOKENS.has(normalizeTokenLower(tokens[boundary])) &&
        !relationHasSemanticClass(relation, "locative") && !relationHasSemanticClass(relation, "accompaniment")) continue;
    qualified = boundary === start || !!suppliedCadenceQualifier(tokens, start, boundary, lead);
  }
  if (!qualified) return false;
  const context = { tokens, limit };
  // A trailing displacement makes the supplied label complete Time wording.
  // The same distinction applies to clock and registered event anchors.
  for (let index = start; index < limit; index++) {
    const offset = resolveEventOffsetRelationSurface(tokens[index].canonical);
    if ((offset === AdviceRelation.Before || offset === AdviceRelation.After) &&
        clinicalDurationAt(context, index + 1, true)) return false;
    const duration = clinicalDurationAt(context, index, true);
    const trailing = duration && duration.end < limit
      ? resolveEventOffsetRelationSurface(tokens[duration.end].canonical) ??
        (duration.end + 1 === limit
          ? resolveActionRelationSurface(normalizeTokenLower(tokens[duration.end])) : undefined)
      : undefined;
    if (trailing === AdviceRelation.Before || trailing === AdviceRelation.After) return false;
  }
  return true;
}

function suppliedEventAnchorStart(tokens: readonly LexToken[], relation?: AdviceRelation): number {
  const lead = tokens[0] && normalizeTokenLower(tokens[0]);
  return lead && (CLOCK_LEAD_TOKENS.has(lead) ||
    (relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
      resolveActionRelationSurface(lead) === relation) ? 1 : 0;
}

/** A registered event can retain its authored qualifiers. A point-time lead
 * belongs to a complete equivalent clock, not to the selected relative offset.
 * Other supplied Time wording remains authoritative. */
function suppliedTimeAnchor(
  label: string, normalized: string, locale: string, quantity?: AdviceArgument["quantity"], relation?: AdviceRelation
): string | undefined {
  const context = suppliedTimeContext(label, locale);
  const { tokens, limit } = context;
  if (quantity) {
    const duration = clinicalDurationAt(context, 0, true);
    if (duration?.end === limit && suppliedTimeDurationMatches(duration, quantity))
      return localizedTimeArgument(normalized, locale) ?? (CLOCK_ARGUMENT.test(normalized) ? normalized : undefined);
  }
  if (!CLOCK_ARGUMENT.test(normalized)) {
    const start = suppliedEventAnchorStart(tokens, relation);
    const event = eventTimingExpressionAt(tokens, start);
    if (!event || event.timing !== normalized) return undefined;
    const end = start + event.length;
    const anchorLabel = start ? label.slice(tokens[start].sourceStart) : label;
    if (end === limit) return anchorLabel;
    if (eventRelativeTimeAt({ tokens, limit }, start, true)?.timing === normalized) return undefined;
    // A nominal's registered locative or accompaniment remains part of its
    // anchor. Other supplied wording can already express the complete Time.
    let qualifierStart = tokens[end]?.lower === "," ? end + 1 : end;
    // The selected event qualifier uses the same parentheses as a clock qualifier.
    // Keep its entire wording; inspect only the registered relation inside them.
    if (tokens[qualifierStart]?.lower === "(" && tokens[limit]?.lower === ")") qualifierStart++;
    qualifierStart = timeQualifierStart(tokens, qualifierStart, limit);
    const qualifierLead = normalizeTokenLower(tokens[qualifierStart]);
    if (quantity) return suppliedTimeAnchorQualifier(tokens, qualifierStart, limit, qualifierLead) ? anchorLabel : undefined;
    const qualifier = resolveActionRelationSurface(qualifierLead);
    return qualifierStart + 1 < limit &&
      (relationHasSemanticClass(qualifier, "locative") || relationHasSemanticClass(qualifier, "accompaniment"))
      ? anchorLabel : undefined;
  }
  // A registered relative governor may adjoin its clock. Segment that clock
  // from its own source boundary: locale word segmentation can otherwise
  // attach the hour to the governor and split the clock at its colon.
  const governor = relation === AdviceRelation.Before || relation === AdviceRelation.After
    ? localizeAdviceRelation(relation, locale, "temporal") : undefined;
  const trimmedLabel = label.replace(/^\s+/, "");
  const clockLabel = governor && trimmedLabel.toLowerCase().startsWith(governor.toLowerCase())
    ? trimmedLabel.slice(governor.length).replace(/^\s+/, "") : label;
  const clockContext = clockLabel === label ? context : suppliedTimeContext(clockLabel, locale);
  const clockTokens = clockContext.tokens;
  const lead = clockTokens[0] && normalizeTokenLower(clockTokens[0]);
  const start = clockLabel === label && lead && (CLOCK_LEAD_TOKENS.has(lead) ||
    (relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
      resolveActionRelationSurface(lead) === relation) ? 1 : 0;
  const clock = parseClockAt(clockTokens, start, clockContext.limit);
  if (!clock) return undefined;
  const clockEnd = start + clock.tokens.length;
  if (clockEnd !== clockContext.limit) {
    let qualifierStart = clockTokens[clockEnd]?.lower === "," ? clockEnd + 1 : clockEnd;
    // The same selected qualifier may be enclosed in parentheses. Its full
    // source remains in clockLabel; only its relation lead is inspected here.
    if (clockTokens[qualifierStart]?.lower === "(" &&
        clockTokens[clockContext.limit]?.lower === ")") qualifierStart++;
    if (!quantity || qualifierStart >= clockContext.limit) return undefined;
    qualifierStart = timeQualifierStart(clockTokens, qualifierStart, clockContext.limit);
    const qualifierLead = normalizeTokenLower(clockTokens[qualifierStart]);
    if (!suppliedTimeAnchorQualifier(clockTokens, qualifierStart, clockContext.limit, qualifierLead)) return undefined;
  }
  // Equivalent clock precision does not turn an anchor into complete Time wording.
  const expected = normalized.split(":");
  if (sameSelectedClock(clock.value, normalized)) return start ? clockLabel.slice(clockTokens[start].sourceStart) : clockLabel;
  // A lower-precision label does not discard nonzero seconds of its selected
  // clock. Distinct complete clock labels keep their existing source authority.
  const actual = clock.value.split(":");
  // The existing clock reader owns precision across its licensed spellings.
  return !clock.secondsSpecified && Number(actual[2] ?? 0) === 0 && expected.length > 2 &&
    Number(actual[0]) === Number(expected[0]) && Number(actual[1]) === Number(expected[1])
    ? clockEnd === clockContext.limit ? normalized
      : normalized + clockLabel.slice(clockTokens[clockEnd - 1].sourceEnd)
    : undefined;
}

/** Internal selection metadata; public locale inputs and callbacks stay unchanged. */
type SelectedTimeInput = Pick<InstructionActionRealizationInput,
  "locale" | "time" | "timeRelation" | "timeWasRendered"> & {
  stockDailyCadence?: true;
  selectedTime?: AdviceArgument;
  frame?: AdviceFrame;
};

/** A complete duration daughter can cover the selected measure in either unit. */
function suppliedTimeDurationMatches(
  duration: NonNullable<ReturnType<typeof clinicalDurationAt>>, quantity: NonNullable<AdviceArgument["quantity"]>
): boolean {
  const unit = getQuantityDurationUnit(quantity);
  const lower = quantity.range ? quantity.range.low : quantity.value;
  const upper = quantity.range?.high;
  return unit !== undefined && duration.comparator === quantity.comparator &&
    Boolean(duration.range) === Boolean(quantity.range) &&
    lower === elapsedDurationInUnit(duration.value, duration.unit, unit) &&
    (upper === undefined ? duration.maximum === undefined : duration.maximum !== undefined &&
      upper === elapsedDurationInUnit(duration.maximum, duration.unit, unit));
}

/** A separate parenthetical duration cannot stand in for the displacement. */
function governedDelay(context: ReturnType<typeof suppliedTimeContext>, quantity: NonNullable<AdviceArgument["quantity"]>) {
  if (context.limit <= 1) return false;
  const duration = clinicalDurationAt(context, 1, true);
  return Boolean(duration && suppliedTimeDurationMatches(duration, quantity));
}

function suppliedDurationOnly(selected: AdviceArgument, wording: string, locale: string) {
  const context = suppliedTimeContext(wording, inferMedicationLocale(wording) ?? locale);
  const duration = clinicalDurationAt(context, 0, true);
  return duration && duration.end === context.limit && selected.quantity &&
    suppliedTimeDurationMatches(duration, selected.quantity);
}

/** Retained source wording is shared by measured-Time realization and audit. */
function completeAuthoredTime(
  selected: AdviceArgument, requested: string | undefined, locale: string
): string | undefined {
  if (requested && !suppliedDurationOnly(selected, requested, locale)) {
    // Without a normalized anchor the selected wording is authoritative,
    // except when it is just the governed tail of this exact measured Time.
    if (selected.quantity && selected.text !== requested) {
      const source = suppliedTimeContext(selected.text, inferMedicationLocale(selected.text) ?? locale);
      const duration = clinicalDurationAt(source, 0, true);
      if (duration && duration.end + 1 < source.limit && suppliedTimeDurationMatches(duration, selected.quantity) &&
          selected.relation && resolveActionRelationSurface(normalizeTokenLower(source.tokens[duration.end])) === selected.relation) {
        const label = suppliedTimeContext(requested, inferMedicationLocale(requested) ?? locale);
        // A translation in another language may supply only the anchor.
        // Without its measured lead, retain the complete authored direction.
        if (inferMedicationLocale(requested) !== inferMedicationLocale(selected.text)) {
          let measured = false;
          for (let index = 0; index < label.limit; index++) {
            const measure = clinicalDurationAt(label, index, true);
            if (measure && suppliedTimeDurationMatches(measure, selected.quantity)) { measured = true; break; }
          }
          if (!measured) return selected.text;
        }
        const anchorStart = duration.end + 1;
        // A bare anchor label can end before a governed qualification.
        // Compare complete lexical tokens, never a prefix of one word.
        const namesAnchor = (start: number) => label.limit > 0 && start + label.limit <= source.limit &&
          label.tokens.slice(0, label.limit).every((token, i) =>
            normalizeTokenLower(token) === normalizeTokenLower(source.tokens[start + i]));
        if (namesAnchor(anchorStart)) return selected.text;
        // A bare nominal can omit the article of the exact source anchor.
        // Possessives and restrictive determiners carry independent meaning.
        const anchor = selected.text.slice(source.tokens[anchorStart].sourceStart).trim();
        const nominal = getInstructionActionLocaleAdapter(inferMedicationLocale(anchor) ?? locale)
          .qualifiedObjectNominal?.(anchor, "");
        if (nominal && (nominal.determiner === "definite" || nominal.determiner === "indefinite") &&
            (nominal.head.trim().toLowerCase() === requested.trim().toLowerCase() ||
             namesAnchor(anchorStart + 1))) return selected.text;
        const requestedNominal = getInstructionActionLocaleAdapter(locale).qualifiedObjectNominal?.(requested, "");
        if (nominal?.determiner === "definite" && requestedNominal?.determiner === "addressee" &&
            requestedNominal.head.toLowerCase() === nominal.head.toLowerCase()) return selected.text;
        // A governed reference can change its determiner without supplying
        // the measured delay. Keep complete labels with a trailing measure.
        if (label.limit > 1 && resolveActionRelationSurface(normalizeTokenLower(label.tokens[0])) === selected.relation) {
          const tail = selected.text.slice(source.tokens[duration.end].sourceStart).trim();
          if (extendsInstructionWording(requested.trim(), tail)) return requested;
          const measure = clinicalDurationAt(label, 1, true);
          if (measure && measure.end === label.limit) return selected.text;
          return governedDelay(label, selected.quantity) ? requested : selected.text;
        }
      }
    }
    return requested;
  }
  return suppliedDurationOnly(selected, selected.text, locale) ? undefined : selected.text;
}

export function retainedTimeArgumentWording(
  selected: AdviceArgument, locale: string, time: string, relation: AdviceArgument["relation"],
  requested: string | undefined
): string | undefined {
  if (!selected.normalized && isAuthoredMeasuredTime(selected)) {
    const chosen = completeAuthoredTime(selected, requested, locale);
    return chosen !== requested ? chosen : undefined;
  }
  if (!selected.quantity || !selected.normalized ||
      (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) ||
      !getQuantityDurationUnit(selected.quantity) ||
      !localizedTimeArgument(selected.normalized, locale) && !CLOCK_ARGUMENT.test(selected.normalized)) return undefined;
  if (requested !== undefined) return qualifiedMeasuredSource(selected, requested, locale, relation);
  const sourceLocale = inferMedicationLocale(selected.text) ?? locale;
  const label = localizedValue(selected.i18n, sourceLocale);
  if (label) {
    const qualified = qualifiedMeasuredSource(selected, label, sourceLocale, relation);
    if (qualified) return qualified;
  }
  const source = label ?? selected.text;
  const stock = localizedTimeArgument(selected.normalized, sourceLocale);
  // A complete source label owns its qualifiers when the target wording is
  // absent. A stock event or the duration alone still uses the code.
  if (!source || source === time || source === selected.normalized ||
      source.trim().toLowerCase() === stock?.trim().toLowerCase()) return undefined;
  const context = suppliedTimeContext(source, sourceLocale);
  // The complete duration daughter is already represented by the selected
  // quantity; it cannot replace the independently selected event and relation.
  const duration = clinicalDurationAt(context, 0, true);
  if (duration?.end === context.limit) return undefined;
  // An unqualified registered anchor or complete typed offset adds no source
  // qualifier. Preserve its established target-locale event/clock realization.
  if (CLOCK_ARGUMENT.test(selected.normalized) &&
      suppliedTimeAnchor(source, selected.normalized, sourceLocale) !== undefined) return undefined;
  const event = eventTimingExpressionAt(context.tokens, 0);
  if (event?.timing === selected.normalized && event.length === context.limit) return undefined;
  if (duration && resolveActionRelationSurface(normalizeTokenLower(context.tokens[duration.end])) === relation) {
    const target = eventTimingExpressionAt(context.tokens, duration.end + 1);
    const unchanged = suppliedTimeDurationMatches(duration, selected.quantity);
    // A complete event has no extra qualifier. Keep its own words only while the measure agrees.
    if (target?.timing === selected.normalized && duration.end + 1 + target.length === context.limit)
      return unchanged && baseLanguageTag(locale) === baseLanguageTag(sourceLocale) ? source : undefined;
    if (unchanged && CLOCK_ARGUMENT.test(selected.normalized) && duration.end + 1 < context.limit &&
        suppliedTimeAnchor(source.slice(context.tokens[duration.end + 1].sourceStart),
          selected.normalized, sourceLocale) !== undefined) return undefined;
  }
  const relative = eventRelativeTimeAt(context, 0);
  if (relative?.timing === selected.normalized && relative.relation === relation &&
      relative.anchorEnd === relative.eventEnd && suppliedTimeDurationMatches(relative.duration, selected.quantity))
    return undefined;
  return source;
}

/** Omitted seconds mean zero, never a wildcard for a different clock. */
function sameSelectedClock(value: string, normalized: string): boolean {
  const actual = value.split(":"), expected = normalized.split(":");
  for (let part = 0; part < 3; part++)
    if (Number(actual[part] ?? 0) !== Number(expected[part] ?? 0)) return false;
  return true;
}

/** Match the selected anchor with the existing provider readers, without rendering it. */
function selectedTimeAnchorEnd(
  context: ReturnType<typeof suppliedTimeContext>, source: string, start: number,
  selected: AdviceArgument, locale: string, allowSuppliedWording: boolean
): number | undefined {
  const { tokens, limit } = context;
  if (start >= limit) return undefined;
  const normalized = selected.normalized ?? selected.text;
  const event = eventTimingExpressionAt(tokens, start);
  if (event?.timing === normalized) return start + event.length;
  if (CLOCK_ARGUMENT.test(normalized)) {
    const clock = parseClockAt(tokens, start, limit);
    if (clock && sameSelectedClock(clock.value, normalized)) return start + clock.tokens.length;
  }
  const retained = source.slice(tokens[start].sourceStart, tokens[limit - 1].sourceEnd).trim();
  const weekday = localizedWeekdayArgument(normalized, locale);
  if (weekday && localizedWeekdayArgument(retained, locale) === weekday) return limit;
  const supplied = allowSuppliedWording
    ? localizedValue(selected.i18n, locale) ?? (selected.normalized === undefined ? selected.text : undefined)
    : undefined;
  const label = supplied?.trim();
  if (!label) return undefined;
  if (retained === label) return limit;
  // A complete authored label can precede more warning text. Its final token
  // must still end at the exact label boundary; a fragment cannot cover Time.
  const end = tokens[start].sourceStart! + label.length;
  if (source.slice(tokens[start].sourceStart, end) !== label) return undefined;
  for (let last = start; last < limit; last++) {
    if (tokens[last].sourceEnd === end) return last + 1;
    if (tokens[last].sourceEnd! > end) break;
  }
  return undefined;
}

/** An extension must include the entire shorter phrase at a word boundary. */
export function extendsInstructionWording(longer: string, shorter: string): boolean {
  if (!shorter || longer.length <= shorter.length ||
      longer.slice(0, shorter.length).toLowerCase() !== shorter.toLowerCase()) return false;
  const rest = longer.slice(shorter.length);
  return /^[\s,;:()]/u.test(rest) || shouldJoinAdjacentSourceTokens(shorter, rest);
}

function pointTimeStart(context: ReturnType<typeof suppliedTimeContext>, relation?: AdviceRelation): number {
  const first = context.tokens[0] && normalizeTokenLower(context.tokens[0]);
  return first && ((relation && resolveActionRelationSurface(first) === relation) ||
    CLOCK_LEAD_TOKENS.has(first)) ? 1 : 0;
}

/** A selected event or clock is only the anchor. An attached restriction
 * still belongs to its wording, even if the schedule covers the point. */
export function qualifiedPointWording(
  selected: AdviceArgument, text = selected.text, relation = selected.relation,
  instructions?: readonly CanonicalAdditionalInstructionExpr[]
): string | undefined {
  if (selected.role !== AdviceArgumentRole.Time || !text || !selected.normalized ||
      selected.quantity || selected.clockAlternatives?.length || text === selected.normalized) return undefined;
  const source = text.trim();
  const locale = inferMedicationLocale(source) ?? "en";
  const context = suppliedTimeContext(source, locale);
  const start = pointTimeStart(context, relation);
  const end = selectedTimeAnchorEnd(context, source, start, selected, locale, false);
  if (end === undefined || end === context.limit) return undefined;
  // A parsed Time span may extend through the next instruction. That
  // instruction owns its own wording, including after a source text edit.
  if (selected.span && instructions?.length) {
    const tail = source.slice(context.tokens[end].sourceStart).trim();
    for (const item of instructions) {
      const wording = item.text?.trim();
      if (!wording) continue;
      if (tail === wording) return undefined;
      const { tokens, limit } = context;
      if (extendsInstructionWording(tail, wording)) {
        const boundary = tokens[end].sourceStart! + wording.length;
        let next = end + 1;
        while (next < limit && tokens[next].sourceStart! < boundary) next++;
        if (next < limit && suppliedCadenceQualifier(tokens, next, limit, normalizeTokenLower(tokens[next])))
          return undefined;
      }
      // A frequency connector can introduce a separate free instruction.
      // Do not take a locative restriction away from its event.
      if (FREQUENCY_CONNECTOR_WORDS_DATA.has(normalizeTokenLower(tokens[end])) &&
          tail.endsWith(" " + wording)) return undefined;
    }
  }
  // The time realizer already supplies the governor.
  return source.slice(context.tokens[start].sourceStart);
}

/** A point label can translate the anchor without translating a restriction
 * attached to it. Both anchors must independently name the selected point. */
export function qualifiedPointSource(
  selected: AdviceArgument, supplied: string, locale: string, relation = selected.relation
): string | undefined {
  if (selected.role !== AdviceArgumentRole.Time || selected.quantity || !selected.normalized ||
      !supplied || !selected.text || selected.text === supplied || selected.clockAlternatives?.length)
    return undefined;
  const label = suppliedTimeContext(supplied, locale);
  const start = pointTimeStart(label, relation);
  if (selectedTimeAnchorEnd(label, supplied, start, selected, locale, false) !== label.limit) return undefined;
  return qualifiedPointWording(selected, selected.text, relation);
}

/** Compare only complete numeric cadence constituents after the same anchor.
 * Other qualifiers remain authored source, including an unmatched restrictor. */
function translatedCadenceCoversSource(
  source: ReturnType<typeof suppliedTimeContext>, start: number,
  suppliedPoint: string, selected: AdviceArgument, locale: string
): boolean {
  const label = suppliedTimeContext(suppliedPoint, locale);
  const labelEnd = selectedTimeAnchorEnd(label, suppliedPoint, 0, selected, locale, false);
  if (labelEnd === undefined || labelEnd === label.limit) return false;
  const left = suppliedCadenceQualifier(source.tokens, start, source.limit, normalizeTokenLower(source.tokens[start]));
  const right = suppliedCadenceQualifier(label.tokens, labelEnd, label.limit, normalizeTokenLower(label.tokens[labelEnd]));
  return !!left && left !== true && !!right && right !== true &&
    left.frequency === right.frequency && left.period === right.period && left.periodMax === right.periodMax &&
    left.unit === right.unit;
}

/** A translated point alone does not replace restrictions attached to a
 * measured source Time. Require the same measure, relation and exact point. */
function qualifiedMeasuredSource(
  selected: AdviceArgument, supplied: string, locale: string, relation = selected.relation
): string | undefined {
  if (!selected.quantity || !selected.normalized || !supplied || !selected.text || selected.text === supplied ||
      (relation !== AdviceRelation.Before && relation !== AdviceRelation.After)) return undefined;
  const suppliedPoint = suppliedTimeAnchor(supplied, selected.normalized, locale, selected.quantity, relation);
  const partialAnchor = suppliedPoint !== undefined;
  if (suppliedPoint && extendsInstructionWording(suppliedPoint, selected.text.trim())) return undefined;
  if (!partialAnchor) {
    const label = suppliedTimeContext(supplied, locale);
    const measure = clinicalDurationAt(label, 0, true);
    if (!measure || !suppliedTimeDurationMatches(measure, selected.quantity)) return undefined;
    if (measure.end !== label.limit) {
      if (measure.end + 1 >= label.limit ||
          resolveActionRelationSurface(normalizeTokenLower(label.tokens[measure.end])) !== relation) return undefined;
      const end = selectedTimeAnchorEnd(label, supplied, measure.end + 1, selected, locale, false);
      if (end === undefined || end < label.limit &&
          !extendsInstructionWording(selected.text.trim(), supplied.trim()) &&
          !translatedCadenceCoversSource(label, end, selected.text.trim(), selected, locale))
        return undefined;
    }
  }
  const source = selected.text.trim();
  const sourceLocale = inferMedicationLocale(source) ?? locale;
  const context = suppliedTimeContext(source, sourceLocale);
  const duration = clinicalDurationAt(context, 0, true);
  if (!duration) {
    // The quantity and governor may be independent fields. Retain only a
    // qualified nominal of this same point that the offset renderer accepts.
    const start = suppliedEventAnchorStart(context.tokens, relation);
    const end = selectedTimeAnchorEnd(context, source, start, selected, sourceLocale, false);
    if (end !== undefined && end < context.limit &&
        suppliedTimeAnchor(source, selected.normalized, sourceLocale, selected.quantity, relation) !== undefined &&
        (!suppliedPoint || !translatedCadenceCoversSource(context, end, suppliedPoint, selected, locale)))
      return source;
    const relative = eventRelativeTimeAt(context, 0, true);
    return relative && relative.timing === selected.normalized && relative.relation === relation &&
      (relative.anchorEnd > relative.eventEnd || relative.end < context.limit) &&
      suppliedTimeDurationMatches(relative.duration, selected.quantity) ? source : undefined;
  }
  if (duration.end + 1 >= context.limit || !suppliedTimeDurationMatches(duration, selected.quantity) ||
      resolveActionRelationSurface(normalizeTokenLower(context.tokens[duration.end])) !== relation)
    return undefined;
  const end = selectedTimeAnchorEnd(context, source, duration.end + 1, selected, sourceLocale, false);
  return end !== undefined && end < context.limit &&
    (!suppliedPoint || !translatedCadenceCoversSource(context, end, suppliedPoint, selected, locale)) ? source : undefined;
}

/** Only the retained condition wording can cover its independently typed Time. */
export function conditionWordingCoversTime(
  wording: string, selected: AdviceArgument, locale: string, suffix?: { start?: number }
): boolean {
  return selectedConditionTimeWording(wording, selected, locale, false, suffix) !== undefined;
}

/** Return covered wording, optionally completing a selected inline label's final measured anchor. */
export function selectedConditionTimeWording(
  wording: string, selected: AdviceArgument, locale: string, completeInline: boolean, suffix?: { start?: number }
): string | undefined {
  const context = suppliedTimeContext(wording, locale);
  const { tokens, limit } = context;
  const supplied = localizedValue(selected.i18n, locale);
  const qualified = supplied && (selected.quantity ? qualifiedMeasuredSource(selected, supplied, locale)
    : qualifiedPointSource(selected, supplied, locale));
  const ownedWording = (qualified || (supplied ?? selected.text)).trim();
  const ownLocale = supplied !== undefined && !qualified ? locale : inferMedicationLocale(ownedWording) ?? locale;
  const ownContext = suppliedTimeContext(ownedWording, ownLocale);
  const ownStart = pointTimeStart(ownContext, selected.relation);
  const ownAnchorEnd = selectedTimeAnchorEnd(ownContext, ownedWording, ownStart, selected, ownLocale, false);
  let completeTypedSource = ownAnchorEnd === ownContext.limit;
  let measuredSourceCoversTime = false;
  let measuredPrefixEnd: number | undefined;
  if (selected.quantity) {
    const duration = clinicalDurationAt(ownContext, 0, true);
    if (duration && suppliedTimeDurationMatches(duration, selected.quantity)) {
      const anchorEnd = duration.end < ownContext.limit &&
        resolveActionRelationSurface(normalizeTokenLower(ownContext.tokens[duration.end])) === selected.relation
        ? selectedTimeAnchorEnd(ownContext, ownedWording, duration.end + 1, selected, ownLocale, false)
        : undefined;
      measuredSourceCoversTime = anchorEnd !== undefined;
      if (completeInline && supplied !== undefined && anchorEnd !== undefined && anchorEnd < ownContext.limit)
        measuredPrefixEnd = ownContext.tokens[anchorEnd - 1].sourceEnd;
      completeTypedSource ||= duration.end === ownContext.limit || anchorEnd === ownContext.limit;
    }
    const relative = eventRelativeTimeAt(ownContext, 0);
    if (relative && relative.timing === selected.normalized && relative.relation === selected.relation &&
        suppliedTimeDurationMatches(relative.duration, selected.quantity)) {
      measuredSourceCoversTime = true;
      completeTypedSource ||= relative.anchorEnd === relative.eventEnd && relative.end === ownContext.limit;
    }
  }
  if (!completeTypedSource) {
    // A normalized anchor cannot erase its independently retained qualifier.
    // An authoritative selected phrase can still own that whole wording.
    // A selected label may already end in the exact duration, relation and
    // anchor of its qualified translation. Only that proved suffix can be
    // completed; an independent audit must still reject the partial label.
    const semanticEnd = tokens[limit - 1]?.sourceEnd ?? wording.length;
    const partialStart = measuredPrefixEnd && wording.endsWith(ownedWording.slice(0, measuredPrefixEnd), semanticEnd)
      ? semanticEnd - measuredPrefixEnd : undefined;
    let retained = false;
    for (let index = 0; index < limit && !retained; index++) {
      const token = tokens[index], leadingNumber = ownContext.tokens[0];
      let start = token.sourceStart!;
      // A registered word segmenter can keep a preceding word and the next
      // numeric daughter in one token. Refine only that proven numeric suffix.
      if (measuredSourceCoversTime && token.kind === LexKind.Word && !token.canonical &&
          leadingNumber?.kind === LexKind.Number && leadingNumber.sourceStart === 0) {
        const numericStart = token.sourceEnd! - leadingNumber.sourceEnd!;
        if (numericStart > start &&
            (numericStart === partialStart ||
             wording.slice(numericStart, numericStart + ownedWording.length) === ownedWording)) {
          const prefix = wording.slice(start, numericStart);
          // A preceding numeral, decimal, comparator or non-provider identifier
          // belongs to a larger expression; it cannot donate this Time boundary.
          for (const segmenter of listMedicationSurfaceSegmenters()) {
            if (baseLanguageTag(segmenter.locale) !== baseLanguageTag(ownLocale)) continue;
            const wordCharacter = segmenter.wordCharacter;
            if (!wordCharacter) continue;
            let ownsPrefix = true;
            for (const character of prefix) if (!wordCharacter.test(character) || !segmenter.script.test(character)) {
              ownsPrefix = false;
              break;
            }
            if (ownsPrefix) { start = numericStart; break; }
          }
        }
      }
      if (start === partialStart && (start > token.sourceStart! || !index ||
          tokens[index - 1].sourceEnd! < start || tokens[index - 1].kind === LexKind.Word)) {
        if (suffix) suffix.start = start;
        return wording.slice(0, start) + ownedWording + wording.slice(semanticEnd);
      }
      const end = start + ownedWording.length;
      if (!ownedWording || wording.slice(start, end) !== ownedWording) continue;
      for (let last = index; last < limit; last++) {
        if (tokens[last].sourceEnd === end) { retained = true; break; }
        if (tokens[last].sourceEnd! > end) break;
      }
    }
    if (!retained) {
      // Complete only a matching final point, with its own selected governor.
      // A different clock or independently qualified finding cannot donate it.
      if (completeInline && !selected.quantity && ownAnchorEnd !== undefined && ownAnchorEnd < ownContext.limit) {
        for (let index = 0; index < limit; index++) {
          if (selected.relation && resolveActionRelationSurface(normalizeTokenLower(tokens[index])) !== selected.relation)
            continue;
          const start = selected.relation ? index + 1 : index;
          if (selectedTimeAnchorEnd(context, wording, start, selected, locale, false) !== limit) continue;
          if (suffix) suffix.start = tokens[index].sourceStart;
          return wording.slice(0, semanticEnd) + ownedWording.slice(ownContext.tokens[ownAnchorEnd - 1].sourceEnd) +
            wording.slice(semanticEnd);
        }
      }
      // Complete a final bare point only behind its matching offset. Coverage
      // checks and incomplete or independently qualified predicates still fail.
      if (completeInline && qualified && selected.quantity && ownAnchorEnd !== undefined &&
          ownAnchorEnd < ownContext.limit) {
        const point = ownedWording.slice(ownContext.tokens[ownStart].sourceStart,
          ownContext.tokens[ownAnchorEnd - 1].sourceEnd);
        for (let index = 0; index < limit; index++) {
          const duration = clinicalDurationAt(context, index, true);
          if (duration && duration.end + 1 < limit && suppliedTimeDurationMatches(duration, selected.quantity) &&
              resolveActionRelationSurface(normalizeTokenLower(tokens[duration.end])) === selected.relation &&
              wording.slice(tokens[duration.end + 1].sourceStart, semanticEnd) === point)
            return wording.slice(0, semanticEnd) + ownedWording.slice(ownContext.tokens[ownAnchorEnd - 1].sourceEnd) +
              wording.slice(semanticEnd);
        }
      }
      return undefined;
    }
    // The whole qualified phrase is already present. Its own typed measure,
    // relation and anchor do not depend on the adjoining condition's tokens.
    if (measuredSourceCoversTime) return wording;
  }
  for (let index = 0; index < limit; index++) {
    if (selected.quantity) {
      const duration = clinicalDurationAt(context, index, true);
      if (duration && duration.end < limit && suppliedTimeDurationMatches(duration, selected.quantity) &&
          resolveActionRelationSurface(normalizeTokenLower(tokens[duration.end])) === selected.relation) {
        const end = selectedTimeAnchorEnd(context, wording, duration.end + 1, selected, locale, true);
        if (end !== undefined) {
          if (suffix && end === limit) suffix.start = tokens[index].sourceStart;
          return wording;
        }
      }
      const relative = eventRelativeTimeAt(context, index);
      if (relative && relative.timing === selected.normalized && relative.relation === selected.relation &&
          suppliedTimeDurationMatches(relative.duration, selected.quantity)) {
        if (suffix && relative.end === limit) suffix.start = tokens[index].sourceStart;
        return wording;
      }
      continue;
    }
    const start = selected.relation
      ? resolveActionRelationSurface(normalizeTokenLower(tokens[index])) === selected.relation ? index + 1 : undefined
      : index;
    if (start === undefined) continue;
    const end = selectedTimeAnchorEnd(context, wording, start, selected, locale, true);
    if (end !== undefined) {
      if (suffix && end === limit) suffix.start = tokens[index].sourceStart;
      return wording;
    }
  }
  return undefined;
}

/** The stock direct-Time renderers cover complete anchors, not qualified source labels. */
export function completeTimeArgumentWordingCovered(
  selected: AdviceArgument, locale: string, relation = selected.relation
): boolean {
  if (selected.role !== AdviceArgumentRole.Time || selected.quantity) return false;
  // Clock limits use a localized governor instead of the direct time renderer.
  if (relation && !relationHasGrammarFeature(relation, "directTimeRealization") &&
      !((relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
        selected.normalized && CLOCK_ARGUMENT.test(selected.normalized))) return false;
  const adapter = getInstructionActionLocaleAdapter(locale);
  if (baseLanguageTag(locale) !== baseLanguageTag(adapter.locale) ||
      (adapter.directTime !== englishDirectTime && adapter.directTime !== thaiDirectTime)) return false;
  const context = suppliedTimeContext(selected.text, inferMedicationLocale(selected.text) ?? locale);
  if (!context.limit) return false;
  const start = pointTimeStart(context, relation);
  return selectedTimeAnchorEnd(context, selected.text, start, selected, locale, false) === context.limit;
}

/** A complete conditional action can also use relation, condition and
 * joining hooks. Never call a live replacement to compare stored wording. */
export function stockConditionalActionWording(locale: string): boolean {
  const adapter = getInstructionActionLocaleAdapter(locale);
  const stock = adapter.locale === "th" ? TH_ADAPTER : adapter.locale === "en" ? EN_ADAPTER : undefined;
  if (!stock) return false;
  for (const key of Object.keys(adapter) as (keyof InstructionActionLocaleAdapter)[]) {
    // Localization installs the site and site-cadence hooks separately.
    // These withholding frames have neither a site nor a cadence adjunct.
    if (key !== "bodySiteTranslation" && key !== "cadenceAdjunct" && adapter[key] !== stock[key]) return false;
  }
  return true;
}

/** Match the declared directive once, even for a multiword action alias. */
export function negatedInstructionHead(source: string): string | undefined {
  const tokens = suppliedLexicalTokens(source, inferMedicationLocale(source) ?? "en", true);
  const start = tokens.length && ACTION_DIRECTIVE_SUBJECTS.has(normalizeTokenLower(tokens[0])) ? 1 : 0;
  if (start >= tokens.length) return;
  const marker = directivesStartingWith(normalizeTokenLower(tokens[start])).find(prefix =>
    prefix.polarity === AdvicePolarity.Negate && start + prefix.parts.length < tokens.length &&
    prefix.parts.every((part, index) => normalizeTokenLower(tokens[start + index]) === part));
  if (marker) return source.slice(tokens[start + marker.parts.length].sourceStart);
}

/** A collective maximum is independent of the site's number of targets. */
export function collectiveDoseWarning(source: string): boolean {
  for (const adapter of ADAPTERS.values()) {
    const pattern = adapter.collectiveDose;
    if (!pattern) continue;
    // Every read starts afresh; a sticky pattern keeps its authored scope.
    pattern.lastIndex = 0;
    if (pattern.test(source)) return true;
  }
  return false;
}

/** Do not call a provider to decide whether a stock translation is possible. */
export function stockProhibitionWording(locale: string): boolean {
  const adapter = getInstructionActionLocaleAdapter(locale);
  const stock = adapter.locale === "th" ? TH_ADAPTER : adapter.locale === "en" ? EN_ADAPTER : undefined;
  return Boolean(stock && adapter.renderNegated === stock.renderNegated && adapter.render === stock.render &&
    adapter.directTime === stock.directTime && adapter.selectLexicalRealization === stock.selectLexicalRealization);
}

/** Compare only this already realized action against its native lexical wording.
 * A registration for another action does not provide a different warning label. */
export function matchesNativeNegatedWording(
  input: InstructionActionRealizationInput, wording: string
): boolean {
  const language = baseLanguageTag(input.locale) ?? input.locale.toLowerCase();
  const native = language === "th" ? TH_ADAPTER : language === "en" ? EN_ADAPTER : undefined;
  return !!native && wording === native.renderNegated(native.selectLexicalRealization?.(input) ?? input, undefined);
}

/** A text-only relative lead must keep the same anchor in either polarity. */
function retainedRelativeTime(c: SelectedTimeInput): string | undefined {
  const selected = c.selectedTime, relation = c.timeRelation;
  if (selected?.role === AdviceArgumentRole.Time && !selected.quantity &&
      (!selected.normalized || CLOCK_ARGUMENT.test(selected.normalized) && selected.text !== selected.normalized) &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
    const wording = localizedValue(selected.i18n, c.locale) ?? selected.text;
    const context = suppliedTimeContext(wording, inferMedicationLocale(wording) ?? c.locale);
    const duration = clinicalDurationAt(context, 0, true);
    if (duration && duration.end < context.limit &&
        resolveActionRelationSurface(normalizeTokenLower(context.tokens[duration.end])) === relation) {
      const anchorStart = duration.end + 1;
      const event = eventTimingExpressionAt(context.tokens, anchorStart);
      const clock = event ? undefined : parseClockAt(context.tokens, anchorStart);
      // A text-only range may qualify a structured clock. Retain it
      // only when the complete wording names that very same clock.
      if ((event || clock) && (!selected.normalized || clock && sameSelectedClock(clock.value, selected.normalized)) &&
          anchorStart + (event?.length ?? clock!.tokens.length) === context.limit) {
        if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
        return wording;
      }
    }
    const relative = selected.normalized ? undefined : eventRelativeTimeAt(context, 0);
    if (relative?.relation === relation) {
      if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
      return wording;
    }
  }
  return undefined;
}

/** Consume the selected typed Time once; locale adapters own direct wording. */
export function realizeTimeArgument(c: SelectedTimeInput): string | undefined {
  if (c.selectedTime && isAuthoredMeasuredTime(c.selectedTime)) {
    const wording = completeAuthoredTime(c.selectedTime, localizedValue(c.selectedTime.i18n, c.locale), c.locale);
    if (wording) {
      if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
      // A supplied reference can retain the governor and its complement
      // while leaving the measured displacement solely in the Quantity.
      if (c.time && c.selectedTime.quantity) {
        const source = suppliedTimeContext(wording, inferMedicationLocale(wording) ?? c.locale);
        if (source.limit > 1 &&
            resolveActionRelationSurface(normalizeTokenLower(source.tokens[0])) === c.selectedTime.relation) {
          if (governedDelay(source, c.selectedTime.quantity)) return wording;
          return joinLocalizedTokens(c.locale, [c.time, wording]);
        }
        // An anchor alone supplies neither the displacement nor its governor.
        if (source.limit && c.selectedTime.relation && !clinicalDurationAt(source, 0, true) &&
            !governedDelay(source, c.selectedTime.quantity) &&
            !eventRelativeTimeAt(source, 0, true) &&
            !resolveActionRelationSurface(normalizeTokenLower(source.tokens[0]))) {
          const lead = localizeAdviceRelation(c.selectedTime.relation, c.locale, "temporal") ?? c.selectedTime.relation;
          return joinLocalizedTokens(c.locale, [c.time, lead, wording]);
        }
      }
      return wording;
    }
  }
  if (!c.time) return undefined;
  const relation = c.timeRelation;
  const selected = c.selectedTime;
  // The alternative limits supply their own governors. Retain the complete
  // authored or translated choice without adding a shared clock prefix.
  if (selected?.clockAlternatives?.length) {
    if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
    return c.time;
  }
  const retainedLead = retainedRelativeTime(c);
  if (retainedLead) return retainedLead;
  if (selected?.quantity && selected.normalized &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
      // A typed clock bound remains an anchor when its measured lead
      // carries a literal unit unavailable in the duration vocabulary.
      (getQuantityDurationUnit(selected.quantity) || CLOCK_ARGUMENT.test(selected.normalized))) {
    const anchor = localizedTimeArgument(selected.normalized, c.locale) ??
      (CLOCK_ARGUMENT.test(selected.normalized) ? selected.normalized : undefined);
    if (anchor) {
      const requested = localizedValue(selected.i18n, c.locale);
      const retained = retainedTimeArgumentWording(selected, c.locale, c.time, relation, requested);
      const supplied = retained ?? requested;
      const suppliedLocale = retained !== undefined ? inferMedicationLocale(selected.text) ?? c.locale : c.locale;
      const suppliedAnchor = supplied === anchor ? supplied
        : supplied ? suppliedTimeAnchor(supplied, selected.normalized, suppliedLocale, selected.quantity, relation) : undefined;
      const suppliedDurationCtx = supplied && supplied !== anchor && suppliedAnchor === undefined
        ? suppliedTimeContext(supplied, suppliedLocale) : undefined;
      const suppliedDuration = suppliedDurationCtx ? clinicalDurationAt(suppliedDurationCtx, 0, true) : undefined;
      const suppliedHasSelectedRelation = Boolean(suppliedDuration && suppliedDurationCtx &&
        suppliedDuration.end < suppliedDurationCtx.tokens.length &&
        resolveActionRelationSurface(normalizeTokenLower(suppliedDurationCtx.tokens[suppliedDuration.end]), ["temporal"]) === relation);
      const qualifiedDurationOnly = Boolean(
        suppliedDuration && !suppliedHasSelectedRelation &&
        !conditionWordingCoversTime(supplied!, selected, suppliedLocale)
      );
      let rendered: string | undefined;
      if (supplied && supplied !== anchor && suppliedAnchor === undefined && !qualifiedDurationOnly) rendered = supplied;
      else {
        const timeText = qualifiedDurationOnly ? supplied! : c.time;
        const adapter = getInstructionActionLocaleAdapter(c.locale);
        const directTime = adapter.directTime;
        const before = relation === AdviceRelation.Before;
        rendered = directTime === englishDirectTime
          ? ENGLISH_COURSE.relativeEvent(timeText, suppliedAnchor ?? anchor, before)
          : directTime === thaiDirectTime
            ? THAI_COURSE.relativeEvent(timeText, suppliedAnchor ?? anchor, before)
            : adapter.directTime?.(timeText, selected, relation, c.locale);
      }
      const complete = rendered ?? joinLocalizedTokens(c.locale, [
        qualifiedDurationOnly ? supplied! : c.time,
        localizeAdviceRelation(relation, c.locale, "temporal") ?? relation,
        suppliedAnchor ?? (qualifiedDurationOnly ? anchor : supplied ?? anchor)
      ]);
      if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
      return complete;
    }
  }
  // "Avoid dinner" avoids the meal itself. It does not say when.
  if (!relation && c.frame?.predicate.semanticClass === "avoidance" && MEAL_TIMES.has(c.selectedTime?.normalized ?? "")) {
    if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
    return c.time;
  }
  const direct = !relation || relationHasGrammarFeature(relation, "directTimeRealization");
  const adapter = direct ? getInstructionActionLocaleAdapter(c.locale) : undefined;
  // Structural compatibility admits the registered provider. A decline keeps
  // the explicit governor; shared realization does not recognize stock words.
  const rendered = adapter?.directTime?.(c.time, c.selectedTime, relation, c.locale);
  const text = rendered ?? (relation
    ? joinLocalizedTokens(c.locale, [localizeAdviceRelation(relation, c.locale, "temporal") ?? relation, c.time])
    : c.selectedTime?.conceptId === "after-first-administration" && (c.selectedTime.quantity?.value !== undefined || c.selectedTime.quantity?.range)
      ? c.selectedTime.text || c.time : c.time);
  if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
  return text;
}

/** A Duration keeps its own governor in every registered action valence.
 * A supplied elapsed prefix retains the valence's existing For wording;
 * other explicit governors always use their registered duration wording. */
export function realizeDurationArgument(
  input: Pick<InstructionActionRealizationInput, "frame" | "locale" | "duration" | "realizerConfig">,
  elapsedPrefix?: string
): string | undefined {
  if (!input.duration) return undefined;
  const relation = input.frame.args.find(argument => argument.role === AdviceArgumentRole.Duration)?.relation;
  // A visit due "in 2 weeks" is that far from now, not inside a two-week span.
  if (relation === AdviceRelation.In && baseLanguageTag(input.locale) === "th" &&
      localizeAdviceRelation(relation, input.locale, "duration") === "ใน") return "ในอีก " + input.duration;
  if (relation && (relation !== AdviceRelation.For || elapsedPrefix === undefined))
    return joinLocalizedTokens(input.locale, [
      localizeAdviceRelation(relation, input.locale, "duration") ?? relation, input.duration
    ]);
  if (elapsedPrefix === undefined && input.realizerConfig)
    elapsedPrefix = medicationInstructionActionLocaleRealizerConfig(input.realizerConfig, input.locale)?.proceduralDurationPrefix;
  if (elapsedPrefix === undefined) {
    const profile = localeRealizationProfile(input.locale);
    elapsedPrefix = profile.durationPrefix ? profile.durationPrefix + profile.tokenSeparator : "";
  }
  return elapsedPrefix + input.duration;
}

/** "For 30 minutes after the dose" lasts that long; without "for" it would
 * start then. Waiting means the same either way and keeps its short form. */
function durationNeedsGovernor(input: Pick<InstructionActionRealizationInput, "frame">, beforeEventOnly = false): boolean {
  const { args, predicate } = input.frame;
  return predicate.semanticClass !== "wait" &&
    args.some(argument => argument.role === AdviceArgumentRole.Duration && argument.relation !== undefined) &&
    (!beforeEventOnly || args.some(argument => argument.role !== AdviceArgumentRole.Duration &&
      (argument.relation === AdviceRelation.After || argument.relation === AdviceRelation.Before)));
}

/** "Check blood pressure every 6 hours for 3 days" keeps the order it was written in. */
function cadencePrecedesDuration(input: Pick<InstructionActionRealizationInput, "frame">): boolean {
  const { args, predicate } = input.frame;
  const time = args.find(arg => arg.role === AdviceArgumentRole.Time), duration = args.find(arg => arg.role === AdviceArgumentRole.Duration);
  return predicate.semanticClass === "follow-up" && Boolean(time?.span && duration?.span && time.span.start < duration.span.start);
}

/** The same typed complements feed either locale's word order. */
function relationDurationContent(c: InstructionActionRealizationInput) {
  const object = c.theme ? joinLocalizedTokens(c.locale, [c.amount, c.theme]) : c.amount ?? c.site;
  const target = c.duration ?? c.activity;
  const targetRelation = c.frame.args.find(argument => argument.role ===
    (c.duration ? AdviceArgumentRole.Duration : AdviceArgumentRole.Activity))?.relation ?? c.frame.relation;
  const relation = target && (c.duration
    ? relationHasGrammarFeature(targetRelation, "durationComplement") || relationHasGrammarFeature(targetRelation, "durationLead")
    : relationHasGrammarFeature(targetRelation, "activityFallback"))
    ? localizeAdviceRelation(targetRelation, c.locale, c.duration ? "duration" : undefined) ?? targetRelation : undefined;
  const objectRelation = !c.amount && !target && !c.time && object &&
    relationHasSemanticClass(c.frame.relation, "locative")
    ? localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation : undefined;
  return { object, target, relation, objectRelation, time: realizeTimeArgument(c) };
}

function renderEnglishRelationDuration(c: InstructionActionRealizationInput): string {
  const { object, target, relation, objectRelation, time } = relationDurationContent(c);
  return `${c.label}${object ? ` ${objectRelation ? objectRelation + " " : ""}${object}` : ""}${renderEnglishAccompaniment(c)}` +
    `${c.manner ? ` ${c.manner}` : ""}${target ? ` ${relation ? relation + " " : ""}${target}` : ""}${time ? ` ${time}` : ""}`;
}

export function quantityOnlyInstructionArgument(arg: AdviceArgument | undefined): boolean {
  return Boolean(arg?.quantity && !arg.conceptId && !arg.coding && !arg.codings?.length &&
    (arg.normalized !== undefined && arg.normalized === arg.quantity.unit ||
      arg.normalized === undefined && !arg.i18n && arg.quantity.value !== undefined &&
      arg.text.replace(/\s+/gu, "") === `${arg.quantity.value}${arg.quantity.unit ?? ""}`));
}

/** A typed measured nominal without its own noun label retains the opaque
 * argument separately; its source text cannot override the current quantity. */
export function instructionArgumentNeedsAuthoredDirections(arg: AdviceArgument, locale: string): boolean {
  const nominal = arg.role === AdviceArgumentRole.Destination || arg.role === AdviceArgumentRole.Substance ||
    arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme || arg.role === AdviceArgumentRole.Material ||
    arg.role === AdviceArgumentRole.Container;
  return nominal && arg.quantity !== undefined &&
    (arg.quantity.value !== undefined || arg.quantity.range?.low !== undefined || arg.quantity.range?.high !== undefined) &&
    arg.normalized === undefined && !localizedValue(arg.i18n, locale) && !quantityOnlyInstructionArgument(arg);
}

function instructionCompanionContent(c: InstructionActionRealizationInput, arg: AdviceArgument) {
  const amount = arg.quantity ? c.translateQuantity(arg.quantity) : undefined;
  const quantityOnly = quantityOnlyInstructionArgument(arg);
  const text = instructionArgumentNeedsAuthoredDirections(arg, c.locale) ? undefined : !quantityOnly || !amount
    ? arg.quantity && !amount ? arg.text || arg.normalized : c.translateArgumentConcept(arg)
    : undefined;
  return { amount, text };
}

/** Typed ownership is shared; each locale only orders the resolved words. */
function mixArgumentContent(c: InstructionActionRealizationInput) {
  let themeArg: AdviceArgument | undefined, substanceArg: AdviceArgument | undefined,
    unmarkedSubstance: AdviceArgument | undefined, unmarkedNominal: AdviceArgument | undefined,
    nominalThemeArg: AdviceArgument | undefined, amountArg: AdviceArgument | undefined;
  let additionalCompanions: AdviceArgument[] | undefined;
  for (const arg of c.frame.args) {
    const nominal = arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Container;
    const material = arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material;
    // Attachment owns the mixing vehicle independently of lexical noun role.
    // An unmarked Substance can be the theme before an explicit WITH vehicle.
    const companion = arg.relation &&
      (relationHasGrammarFeature(arg.relation, "accompanimentComplement") ||
        relationHasSemanticClass(arg.relation, "accompaniment") ||
        relationHasSemanticClass(arg.relation, "locative"));
    if (!arg.relation) {
      if (arg.role === AdviceArgumentRole.Theme) themeArg ??= arg;
      else if (nominal) {
        if (!nominalThemeArg) nominalThemeArg = arg;
        else unmarkedNominal ??= arg;
      }
    }
    if (companion && (material || nominal || arg.role === AdviceArgumentRole.Theme)) {
      if (!substanceArg) substanceArg = arg;
      else (additionalCompanions ??= []).push(arg);
    } else if (!unmarkedSubstance && material && !arg.relation) unmarkedSubstance = arg;
    if (!amountArg && arg.role === AdviceArgumentRole.Amount) amountArg = arg;
  }
  // A locative container accompanies the selected material in either argument order.
  if (unmarkedSubstance && substanceArg &&
      (substanceArg.role === AdviceArgumentRole.Object || substanceArg.role === AdviceArgumentRole.Container) &&
      relationHasSemanticClass(substanceArg.relation, "locative")) {
    (additionalCompanions ??= []).unshift(substanceArg);
    substanceArg = unmarkedSubstance;
    unmarkedSubstance = undefined;
  }
  // Typed Theme wins over an earlier nominal fallback. With a real Theme,
  // the first unmarked nominal remains available as the legacy vehicle.
  if (themeArg) unmarkedNominal = nominalThemeArg;
  else themeArg = nominalThemeArg;
  if (substanceArg) themeArg ??= unmarkedSubstance;
  else {
    substanceArg = unmarkedSubstance;
    // Saved graphs can attach WITH to the frame while their distinct
    // instrument/container keeps its original nominal lexical role.
    if (!substanceArg && c.frame.relation &&
        (relationHasGrammarFeature(c.frame.relation, "accompanimentComplement") ||
          relationHasSemanticClass(c.frame.relation, "accompaniment") ||
          relationHasSemanticClass(c.frame.relation, "locative"))) {
      const legacyVehicle = unmarkedNominal ?? (themeArg &&
        (themeArg.role === AdviceArgumentRole.Object || themeArg.role === AdviceArgumentRole.Container)
        ? themeArg : undefined);
      if (legacyVehicle) {
        substanceArg = legacyVehicle;
        if (themeArg === legacyVehicle) themeArg = undefined;
      }
    }
  }
  const themeAmount = themeArg?.quantity ? c.translateQuantity(themeArg.quantity) : undefined;
  // A quantity-only daughter carries its unit as normalized identity; it has
  // no ingredient noun to repeat as "5 mL of mL".
  const quantityOnlyTheme = quantityOnlyInstructionArgument(themeArg);
  const theme = themeArg && !instructionArgumentNeedsAuthoredDirections(themeArg, c.locale) && (!quantityOnlyTheme || !themeAmount)
    ? themeArg.quantity && !themeAmount
      ? themeArg.text || themeArg.normalized
      : c.translateArgumentConcept(themeArg)
    : undefined;
  const substanceQuantity = substanceArg?.quantity ? c.translateQuantity(substanceArg.quantity) : undefined;
  const quantityOnlySubstance = quantityOnlyInstructionArgument(substanceArg);
  const substance = substanceArg && !instructionArgumentNeedsAuthoredDirections(substanceArg, c.locale) && (!quantityOnlySubstance || !substanceQuantity)
    ? substanceArg.quantity && !substanceQuantity
      ? substanceArg.text || substanceArg.normalized
      : c.translateArgumentConcept(substanceArg)
    : substanceArg ? undefined : c.substance;
  // c.amount already preserves a partial quantity's authored wording. Reusing
  // it avoids fabricating a number or attaching a tablet amount to plain water.
  const coextensiveAmount = themeArg && amountArg?.quantity &&
    themeArg.text.trim() === amountArg.text.trim() ? c.amount : undefined;
  // The parser may retain an Amount inside an unquantified Object such as
  // "1 tab under tongue". Its authored Amount label and source containment
  // identify that same dose without comparing localized unit wording.
  const sourceAmount = !themeArg?.quantity && amountArg?.quantity ? amountArg.text.trim() : undefined;
  const sourceOffset = themeArg && sourceAmount ? themeArg.text.indexOf(sourceAmount) : -1;
  const containsSourceAmount = Boolean(themeArg && sourceAmount && sourceOffset >= 0 &&
    !themeArg.relation &&
    (!themeArg.span || !amountArg?.span ||
      themeArg.span.start <= amountArg.span.start && themeArg.span.end >= amountArg.span.end) &&
    (sourceOffset === 0 || !/[a-z0-9]/i.test(themeArg.text[sourceOffset - 1])) &&
    (sourceOffset + sourceAmount.length === themeArg.text.length ||
      !/[a-z0-9]/i.test(themeArg.text[sourceOffset + sourceAmount.length])));
  const amountAlreadyInTheme = Boolean(coextensiveAmount || containsSourceAmount ||
    themeArg?.quantity && amountArg?.quantity &&
      themeArg.quantity.value === amountArg.quantity.value &&
      themeArg.quantity.unit === amountArg.quantity.unit &&
      themeArg.text.includes(amountArg.text.trim()));
  // A separate medication Amount belongs with the Theme, never with an
  // unmeasured accompaniment. A measured Substance owns its own quantity.
  const vehicleRelation = substanceArg?.relation ??
    (additionalCompanions?.some(arg => arg.relation === c.frame.relation) ? undefined : c.frame.relation);
  const vehicleAmount = amountArg?.conceptId && amountArg.relation &&
    (relationHasSemanticClass(amountArg.relation, "accompaniment") ||
      relationHasSemanticClass(amountArg.relation, "locative"));
  const hasSeparateVehicle = substanceArg && vehicleRelation &&
    (relationHasGrammarFeature(vehicleRelation, "accompanimentComplement") ||
      relationHasSemanticClass(vehicleRelation, "accompaniment") ||
      relationHasSemanticClass(vehicleRelation, "locative"));
  const primaryAmount = !vehicleAmount && (themeArg || hasSeparateVehicle) && !amountAlreadyInTheme ? c.amount : undefined;
  const substanceAmount = substanceArg?.quantity ? substanceQuantity
    : vehicleAmount ? c.amount : themeArg || hasSeparateVehicle || amountAlreadyInTheme ? undefined : c.amount;
  return { theme, themeAmount, substance, substanceArg, amountArg, additionalCompanions, vehicleRelation,
    coextensiveAmount, primaryAmount, substanceAmount };
}

const WEEKDAY_ARGUMENTS = new Map<string, { day: string; labels: Record<string, string> }>();
const RECURRING_ENGLISH_WEEKDAYS = new Set<string>();
for (const entry of lexicalClasses.calendarWeekdayLexemes) {
  const weekday = { day: entry.day, labels: { en: ENGLISH_DAY_NAMES[entry.day], th: THAI_DAY_NAMES[entry.day] } };
  for (const form of entry.en) WEEKDAY_ARGUMENTS.set(form, weekday);
  for (const form of entry.recurringEn) RECURRING_ENGLISH_WEEKDAYS.add(form);
  // Contextual short Thai aliases remain the calendar parser's responsibility.
  for (const form of entry.th) {
    WEEKDAY_ARGUMENTS.set(form, weekday);
    WEEKDAY_ARGUMENTS.set(lexicalClasses.calendarWeekdayPrefix + form, weekday);
  }
}

/** Realize an already selected weekday Time through the existing locale labels. */
export function localizedWeekdayArgument(
  value: string, locale: string | undefined, weekdayName?: (day: string) => string
): string | undefined {
  const weekday = WEEKDAY_ARGUMENTS.get(value.trim().toLowerCase());
  if (!weekday) return undefined;
  return weekdayName?.(weekday.day) ?? localizedValue(weekday.labels, locale) ?? localizedValue(weekday.labels, "en");
}

/** Existing stock concept and clock meanings supplement each stock adapter's wording. */
function stockTimeArgumentHasMeaning(time: string, selected: AdviceArgument | undefined, locale: string): boolean {
  const value = selected?.normalized ?? time;
  if (selected?.role === AdviceArgumentRole.Time && localizedWeekdayArgument(value, locale) &&
      !localizedWeekdayArgument(time, locale)) return false;
  return Boolean(selected?.conceptId) || CLOCK_ARGUMENT.test(value) ||
    Boolean(localizedTimeArgument(value, locale)) || Boolean(localizedWeekdayArgument(value, locale)) ||
    !selected && resolveMedicationInstructionConcept(value)?.role === AdviceArgumentRole.Time;
}

function directRelativeTimeLabel(
  supplied: string | undefined, selected: AdviceArgument, relation: AdviceRelation, locale: string
): { complete?: string; anchor?: string } {
  const defaultAnchor = localizedTimeArgument(selected.normalized!, locale) ??
    (CLOCK_ARGUMENT.test(selected.normalized!) ? selected.normalized : undefined);
  if (!supplied || supplied === defaultAnchor || supplied === selected.normalized) return { anchor: supplied ?? defaultAnchor };
  const suppliedAnchor = suppliedTimeAnchor(supplied, selected.normalized!, locale, selected.quantity!, relation);
  if (suppliedAnchor !== undefined) return { anchor: suppliedAnchor };
  const ctx = suppliedTimeContext(supplied, locale);
  const dur = clinicalDurationAt(ctx, 0, true);
  const hasRelation = Boolean(dur && dur.end < ctx.tokens.length &&
    resolveActionRelationSurface(normalizeTokenLower(ctx.tokens[dur.end]), ["temporal"]) === relation);
  const durationOnly = Boolean(dur && !hasRelation && !conditionWordingCoversTime(supplied, selected, locale));
  if (!durationOnly) return { complete: supplied };
  return { anchor: defaultAnchor };
}

/** One or more coordinated clocks as they are spoken: "8am or at 10:30 pm". */
const SPOKEN_CLOCKS = /^[0-9]{1,2}(?::[0-9]{2})?\s*[ap]m(?:\s+(?:or|and)\s+(?:at\s+)?[0-9]{1,2}(?::[0-9]{2})?\s*[ap]m)*$/iu;

function englishDirectTime(time: string, selected?: AdviceArgument, relation?: AdviceRelation, locale = "en"): string | undefined {
  if (selected?.quantity && selected.normalized &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
    const resolved = directRelativeTimeLabel(localizedValue(selected.i18n, locale), selected, relation, locale);
    if (resolved.complete) return resolved.complete;
    if (resolved.anchor) return ENGLISH_COURSE.relativeEvent(time, resolved.anchor, relation === AdviceRelation.Before);
  }
  if (selected?.conceptId === "usual-regimen-time") return "at the usual time";
  if (selected?.conceptId === "remembered-dose-time" && !relation) return time;
  if (!relation && selected?.conceptId === "after-first-administration" && (selected.quantity?.value !== undefined || selected.quantity?.range)) {
    const anchor = localizedValue(selected.i18n, locale);
    return anchor ? time + " " + anchor : selected.text || time;
  }
  // A translated cadence ("every 3 months") is complete without "at".
  if (!relation && selected && !selected.normalized && time !== selected.text &&
      (EVERY_INTERVAL_TOKENS_DATA.has(time.split(" ")[0].toLowerCase()) || FREQUENCY_ADVERB_UNITS_DATA.has(time.toLowerCase()) ||
        /^(?:once|twice|[\d.]+ times)\b/iu.test(time))) return time;
  if (!relation && selected?.conceptId === "each-administration") return time;
  if (!relation && selected && !selected.normalized && time === selected.text) {
    const context = suppliedTimeContext(time, locale);
    const lead = context.limit && normalizeTokenLower(context.tokens[0]);
    if (lead && (EVERY_INTERVAL_TOKENS_DATA.has(lead) || suppliedCadenceQualifier(context.tokens, 0, context.limit, lead) ||
        context.limit === 1 && (compactIntervalParts(lead) || compactFrequencyParts(lead)))) return time;
    const boundary = time.search(/\s/u);
    const governor = boundary > 0 ? resolveActionRelationSurface(time.slice(0, boundary).toLowerCase()) : undefined;
    if (governor === AdviceRelation.Before || governor === AdviceRelation.After) return time;
  }
  const authoredWeekday = selected && (relation === undefined || relation === AdviceRelation.On) && localizedValue(selected.i18n, locale) === undefined
    ? localizedWeekdayArgument(selected.text, "en") : undefined;
  if (authoredWeekday && RECURRING_ENGLISH_WEEKDAYS.has(selected!.text.trim().toLowerCase()))
    return joinLocalizedTokens("en", [localizeAdviceRelation(AdviceRelation.On, "en", "temporal"), authoredWeekday + "s"]);
  const weekday = localizedWeekdayArgument(time, "en");
  if (weekday) return joinLocalizedTokens("en", [
    localizeAdviceRelation(AdviceRelation.On, "en", "temporal"), weekday
  ]);
  if (relation === AdviceRelation.On && /\sdays?$/iu.test(time)) return "on " + time;
  if (relation === AdviceRelation.On && SPOKEN_CLOCKS.test(time)) return "at " + time;
  const lower = time.toLowerCase();
  return lower === "immediately" || lower === "immediate" ? "immediately"
    : lower === "night" ? "at night"
    : lower === "bed" || lower === "bedtime" || lower === "sleep" ? "at bedtime"
      : /^(?:the )?(?:morning|afternoon|evening)$/.test(lower)
        ? `in ${lower.startsWith("the ") ? lower : `the ${lower}`}`
        : !relation || stockTimeArgumentHasMeaning(time, selected, locale) ? `at ${time}` : undefined;
}

/** These lexical valences use shared composition for a selected relative
 * activity. Providers may retain their own realization of that constituent. */
export function hasRelativeActivityRealization(
  realizer: MedicationInstructionActionRealizer, input: InstructionActionRealizationInput
): boolean {
  const relation = input.selectedActivity?.relation;
  if (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return false;
  if (realizer === "activity" || realizer === "duration-activity") return true;
  if (realizer !== "default") return false;
  // A default action uses the same relative constituent only when its typed
  // measurement belongs to that selected Activity, including under negation.
  const duration = input.frame.args.find(argument => argument.role === AdviceArgumentRole.Duration);
  return Boolean(duration?.quantity && duration.relation === relation);
}

function renderEnglish(
  realizer: MedicationInstructionActionRealizer, c: InstructionActionRealizationInput & SelectedTimeInput
): string | undefined {
  switch (realizer) {
    case "source-faithful": {
      if (!/[\u0E00-\u0E7F]/u.test(c.frame.sourceText)) {
        const text = c.frame.sourceText.trim();
        return text ? text.charAt(0).toUpperCase() + text.slice(1) : c.label;
      }
      return "Adjust use according to symptoms";
    }
    case "container-activity": {
      const container = c.container ?? c.theme;
      const relation = c.frame.relation
        ? localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation
        : "before";
      const time = realizeTimeArgument(c);
      return `${c.label}${container ? ` ${container}` : ""}${c.manner ? ` ${c.manner}` : ""}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}${c.activity ? ` ${relation} ${c.activity}` : ""}${time ? ` ${time}` : ""}`;
    }
    case "theme-destination-amount":
      return `${c.label}${c.theme ? ` ${c.theme}` : ""}${c.amount ? ` ${c.amount}` : ""}${c.destination ? ` into ${c.destination}` : ""}`;
    case "mix-substance": {
      const { theme, themeAmount, substance, substanceArg, amountArg, additionalCompanions, vehicleRelation,
        coextensiveAmount, primaryAmount, substanceAmount } = mixArgumentContent(c);
      const themeText = theme
        ? ` ${primaryAmount ? `${primaryAmount} of ` : ""}${coextensiveAmount ?? (themeAmount ? `${themeAmount} of ${theme}` : theme)}`
        : primaryAmount || coextensiveAmount || themeAmount
          ? " " + (primaryAmount ?? coextensiveAmount ?? themeAmount) : "";
      const amountText = substanceAmount ? substanceAmount +
        (substance ? amountArg?.conceptId && !substanceArg?.quantity ? " of " : " " : "") : "";
      const materialRelation = vehicleRelation === AdviceRelation.To ? "with" : vehicleRelation &&
        (relationHasSemanticClass(vehicleRelation, "accompaniment") ||
          relationHasSemanticClass(vehicleRelation, "locative"))
        ? localizeAdviceRelation(vehicleRelation, c.locale) ?? vehicleRelation
        : "with";
      const time = realizeTimeArgument(c);
      let companionsText = "";
      if (additionalCompanions) for (const arg of additionalCompanions) {
        const { amount, text } = instructionCompanionContent(c, arg);
        // "Over four hours" is a span; do not restate its relation as place or day "on".
        const spanned = arg.relation === AdviceRelation.On && arg.span && c.frame.sourceText &&
          /^(?:[0-9.–-]+|[a-z]+)\s*(?:seconds?|secs?|minutes?|mins?|hours?|hrs?)$/iu.test(arg.text) &&
          /\bover\s*$/iu.test(c.frame.sourceText.slice(0, arg.span.start - c.frame.span.start));
        const relation = spanned ? "over" : substance && materialRelation === "with" &&
          arg.relation === AdviceRelation.With ? "and" : localizeAdviceRelation(arg.relation!, c.locale) ?? arg.relation;
        if (amount || text) companionsText += ` ${relation} ${amount ?? ""}${amount && text ? " " : ""}${text ?? ""}`;
      }
      return `${c.label}${themeText}${substance || substanceAmount ? ` ${materialRelation} ${amountText}${substance ?? ""}` : ""}${companionsText}${placedOnSite(c, " ")}${time ? ` ${time}` : ""}`;
    }
    case "site-relation": {
      const object = siteRelationObject(c);
      const amount = c.amount ? ` ${c.amount}` : "";
      const activity = siteRelationActivity(c);
      const relationTarget = c.time ?? activity;
      const manner = c.manner ? ` ${c.manner}` : "";
      const substance = renderEnglishAccompaniment(c);
      const elapsed = c.duration ? ` ${realizeDurationArgument(c, "for ")}` : "";
      const result = c.result ? ` until ${c.result}` : "";
      if (relationTarget) {
        const target = object && (!c.site || !suppressSite(c)) ? ` ${object}` : "";
        if (c.time) {
          const timePhrase = realizeTimeArgument(c);
          return `${c.label}${amount}${target}${manner}${elapsed}${substance}${result} ${timePhrase}${activity ? ` ${activity}` : ""}`;
        }
        return `${c.label}${amount}${target}${manner}${elapsed}${substance}${result} ${activity}`;
      }
      if (object) return `${c.label}${amount} ${object}${manner}${elapsed}${substance}${result}`;
      return `${c.label}${amount}${manner}${elapsed}${substance}${result}`;
    }
    case "object-amount-material": {
      const object = siteRelationObject(c);
      const time = realizeTimeArgument(c);
      const duration = c.duration ? ` ${realizeDurationArgument(c, "for ")}` : "";
      return `${c.label}${object ? ` ${object}` : ""}${c.amount ? ` ${c.amount}` : ""}${renderEnglishAccompaniment(c, true)}${duration}${time ? ` ${time}` : ""}`;
    }
    case "prime": {
      const object = c.theme ?? c.container;
      const time = realizeTimeArgument(c);
      return `${c.label}${object ? ` ${object}` : ""}${c.amount ? ` with ${c.amount}` : ""}${c.material ? ` ${c.material}` : ""}${time ? ` ${time}` : ""}`;
    }
    case "amount-duration": {
      const relationTarget = c.activity;
      const relation = relationHasGrammarFeature(c.frame.relation, "activityFallback")
        ? localizeAdviceRelation(c.frame.relation, c.locale) : undefined;
      const amount = c.amount ? (c.frame.predicate.lemma === "rinse_mouth" ? " with " : " ") + c.amount : "";
      const base = `${c.label}${c.manner ? ` ${c.manner}` : ""}${amount}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}${renderEnglishAccompaniment(c)}`;
      const body = relation && relationTarget ? `${base} ${relation} ${relationTarget}` : base;
      const time = realizeTimeArgument(c);
      return time ? `${body} ${time}` : body;
    }
    case "object-duration": {
      const object = joinLocalizedTokens(c.locale, [heldMaterial(c), c.site ? siteRelationObject(c) : c.theme]);
      const time = realizeTimeArgument(c);
      const duration = c.duration ? ` ${realizeDurationArgument(c, "for ")}` : "";
      return `${c.label}${object ? ` ${object}` : ""}${c.manner ? ` ${c.manner}` : ""}${renderEnglishAccompaniment(c)}${
        cadencePrecedesDuration(c) ? `${time ? ` ${time}` : ""}${duration}` : `${duration}${time ? ` ${time}` : ""}`}`;
    }
    case "object-time": {
      const object = c.theme ?? c.site;
      const time = realizeTimeArgument(c);
      const amount = c.amount ? (c.theme ? " (" + c.amount + ")" : " " + c.amount) : "";
      const site = c.theme && c.site ? " to " + c.site : "";
      const head = c.label + (object ? " " + object : "") + (c.manner ? " " + c.manner : "") + amount + site;
      const duration = c.duration ? " " + realizeDurationArgument(c, "for ") : "";
      // Keep two adjacent measures apart when the time itself carries a lead.
      if (time && c.selectedTime?.quantity) return head + " " + time + duration;
      return head + duration + (time ? " " + time : "");
    }
    case "separable-object-relation": {
      const object = c.theme ?? c.site;
      const alias = c.definition?.separableAliases?.find((candidate) =>
        !/[\u0E00-\u0E7F]/u.test(candidate.lead + candidate.particle));
      if (!alias) return renderEnglishRelationDuration(c);
      const { target, relation, time } = relationDurationContent(c);
      return `${alias.lead}${object ? ` ${object}` : ""} ${alias.particle}` +
        `${target ? ` ${relation ? relation + " " : ""}${target}` : ""}${time ? ` ${time}` : ""}`;
    }
    case "relation-duration": return renderEnglishRelationDuration(c);
    case "leave-duration": {
      const durationArg = c.frame.args.find((arg) => arg.role === AdviceArgumentRole.Duration);
      const time = realizeTimeArgument(c);
      const lead = `${c.label} on${time ? ` ${time}` : ""}`;
      if (durationArg?.conceptId === "overnight" && c.duration) return `${lead} ${c.duration}`;
      return `${lead}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}`;
    }
    case "duration": {
      const object = c.theme ?? (suppressSite(c) ? undefined : c.site);
      const time = realizeTimeArgument(c);
      return `${c.label}${object ? ` ${object}` : ""}${c.manner ? ` ${c.manner}` : ""}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}${time ? ` ${time}` : ""}`;
    }
    case "duration-activity": {
      if (hasRelativeActivityRealization(realizer, c)) return undefined;
      const head = c.theme && c.activity ? `${c.label} ${c.theme}` : c.label;
      const target = c.activity ?? c.substance ?? c.result;
      // "Lie down immediately" keeps its adverb; it has no activity to carry it.
      if (!target) {
        const time = realizeTimeArgument(c);
        return `${c.label}${c.duration ? ` ${realizeDurationArgument(c, durationNeedsGovernor(c) ? undefined : "")}` : ""}${time ? ` ${time}` : ""}`;
      }
      if (c.frame.relation) {
        const relation = localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation;
        return `${head}${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""} ${relation} ${target}`;
      }
      return `${head}${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""} ${target}`;
    }
    case "activity": {
      if (hasRelativeActivityRealization(realizer, c)) return undefined;
      // A lone generic object stays implicit; beside an activity it names
      // what that activity treats.
      const base = c.activity ? `${c.label}${c.theme ? ` ${c.theme}` : ""} ${c.activity}` : c.label;
      return c.duration ? `${base} ${realizeDurationArgument(c, "for ")}` : base;
    }
    default: return undefined;
  }
}

export const TH_POSITIVE_MODALITY_PREFIX: Partial<Record<AdviceModality, string>> = {
  [AdviceModality.May]: "อาจ", [AdviceModality.Can]: "สามารถ",
  [AdviceModality.Might]: "อาจ", [AdviceModality.Could]: "อาจ",
  [AdviceModality.Should]: "ควร", [AdviceModality.Must]: "ต้อง", [AdviceModality.Need]: "จำเป็นต้อง"
};

function renderThaiRelationDuration(c: InstructionActionRealizationInput): string {
  const { object, target, relation, objectRelation, time } = relationDurationContent(c);
  return thaiText`${c.label}${objectRelation}${object}${renderThaiAccompaniment(c)}${c.manner}${target && relation}${target}${time}`;
}

const MEAL_TIMES = new Set<string>([EventTiming.Meal, EventTiming.Breakfast, EventTiming.Lunch, EventTiming.Dinner]);
function mealQualifiedObject(source: string): boolean {
  const first = /^([a-z]+)\s+[a-z]/iu.exec(source)?.[1].toLowerCase();
  return !!first && MEAL_TIMES.has(EVENT_TIMING_TOKENS[first]);
}

function thaiTimeHead(time: string): string | undefined {
  return time === "กลางคืน" ? "ตอนกลางคืน"
    : time === "นอน" || time === "bedtime" ? "ก่อนนอน" : undefined;
}

function thaiDirectTime(time: string, selected?: AdviceArgument, relation?: AdviceRelation, locale = "th"): string | undefined {
  if (selected?.quantity && selected.normalized &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
    const resolved = directRelativeTimeLabel(localizedValue(selected.i18n, locale), selected, relation, locale);
    if (resolved.complete) return resolved.complete;
    if (resolved.anchor) return THAI_COURSE.relativeEvent(time, resolved.anchor, relation === AdviceRelation.Before);
  }
  if (selected?.conceptId === "usual-regimen-time") return "ตามเวลาปกติ";
  if (!relation && selected?.conceptId === "after-first-administration" && (selected.quantity?.value !== undefined || selected.quantity?.range)) {
    const anchor = localizedValue(selected.i18n, locale);
    return anchor ? thaiText`${anchor}${time}` : selected.text || time;
  }
  const authoredWeekday = selected && (relation === undefined || relation === AdviceRelation.On) && localizedValue(selected.i18n, locale) === undefined
    ? localizedWeekdayArgument(selected.text, "th") : undefined;
  if (authoredWeekday && RECURRING_ENGLISH_WEEKDAYS.has(selected!.text.trim().toLowerCase()))
    return `ทุก${authoredWeekday}`;
  if (relation === AdviceRelation.On && MEAL_TIMES.has(selected?.normalized ?? "")) return "พร้อม" + time;
  // "on dialysis days": the day nominal needs its own locative.
  if (relation === AdviceRelation.On && /^วัน(?:ที่|ฟอก|อด)[ก-๙]/u.test(time)) return "ใน" + time;
  const weekday = localizedWeekdayArgument(time, "th");
  if (weekday) return joinLocalizedTokens("th", [
    localizeAdviceRelation(AdviceRelation.On, "th", "temporal"), weekday
  ]);
  if (CLOCK_ARGUMENT.test(time)) return ` เวลา ${time}`;
  if (SPOKEN_CLOCKS.test(time)) return ` เวลา ${time.replace(/\s+(or|and)\s+(?:at\s+)?/giu, (_, word: string) =>
    word.toLowerCase() === "or" ? " หรือ เวลา " : " และ เวลา ").replace(/([0-9]{1,2})(?::([0-9]{2}))?\s*([ap])m/giu,
    (_, hour: string, minute: string | undefined, half: string) =>
      ("0" + (Number(hour) % 12 + (half.toLowerCase() === "p" ? 12 : 0))).slice(-2) + ":" + (minute ?? "00"))}`;
  return thaiTimeHead(time) ??
    (!relation || stockTimeArgumentHasMeaning(time, selected, locale) ? time : undefined);
}

function renderThai(realizer: MedicationInstructionActionRealizer, c: InstructionActionRealizationInput): string | undefined {
  switch (realizer) {
    case "source-faithful":
      return /[\u0E00-\u0E7F]/u.test(c.frame.sourceText) ? c.frame.sourceText.trim() : "ปรับการใช้ตามอาการ";
    case "container-activity": {
      const container = c.container ?? c.theme;
      const relation = c.frame.relation
        ? localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation
        : "ก่อน";
      const time = realizeTimeArgument(c);
      return thaiText`${c.label}${container}${c.manner}${c.manner && c.duration ? " " : ""}${realizeDurationArgument(c, "เป็นเวลา ")}${c.activity && relation}${c.activity}${time}`;
    }
    case "theme-destination-amount":
      return thaiText`${c.label}${c.theme}${c.destination ? thaiText`ลง${c.destination}` : ""}${c.amount ? ` ${c.amount}` : ""}`;
    case "mix-substance": {
      const { theme, themeAmount, substance, substanceArg, amountArg, additionalCompanions, vehicleRelation,
        coextensiveAmount, primaryAmount, substanceAmount } = mixArgumentContent(c);
      const themeText = theme ? (coextensiveAmount ??
        `${theme}${themeAmount ? ` ${themeAmount}` : ""}${primaryAmount ? ` ${primaryAmount}` : ""}`) : primaryAmount ?? coextensiveAmount ?? themeAmount ?? "";
      const amountSeparator = substanceArg?.quantity ? " " : amountArg?.conceptId ? "" : " ";
      const materialRelation = vehicleRelation === AdviceRelation.Without
        ? "โดยไม่ใช้"
        : vehicleRelation && relationHasSemanticClass(vehicleRelation, "locative")
          ? vehicleRelation === AdviceRelation.To ? "กับ" : vehicleRelation === AdviceRelation.Into ? "ลงใน"
            : localizeAdviceRelation(vehicleRelation, c.locale) ?? vehicleRelation
          : themeText ? "กับ" : vehicleRelation === AdviceRelation.With ? "ด้วย" : "";
      const substanceText = substance || substanceAmount
        ? thaiText`${materialRelation}${substance}${substanceAmount ? (substance ? amountSeparator : "") + substanceAmount : ""}` : "";
      const time = realizeTimeArgument(c);
      let companionsText = "";
      if (additionalCompanions) for (const arg of additionalCompanions) {
        const { amount, text } = instructionCompanionContent(c, arg);
        const relation = arg.relation === AdviceRelation.Without ? "โดยไม่ใช้"
          : substance && (materialRelation === "กับ" || materialRelation === "ด้วย") && arg.relation === AdviceRelation.With ? "และ"
          : relationHasSemanticClass(arg.relation, "locative")
            ? localizeAdviceRelation(arg.relation!, c.locale) ?? arg.relation : "กับ";
        if (amount || text) companionsText += thaiText`${relation}${text}${text && amount ? " " : ""}${amount}`;
      }
      const placement = placedOnSite(c, "");
      return thaiText`${c.label}${themeText}${substanceText}${companionsText}${placement && themeText ? " " : ""}${placement}${time}`;
    }
    case "site-relation": {
      const object = siteRelationObject(c);
      const amount = c.amount;
      const activity = siteRelationActivity(c);
      const relationTarget = c.time ?? activity;
      const manner = c.manner ?? "";
      const substance = renderThaiAccompaniment(c);
      const elapsed = c.duration ? realizeDurationArgument(c, "เป็นเวลา ") : "";
      const result = c.result ? thaiText`ให้${c.result}` : "";
      if (relationTarget) {
        const target = object && (!c.site || !suppressSite(c)) ? object : "";
        if (c.time) {
          const timePhrase = realizeTimeArgument(c);
          return thaiText`${c.label}${amount}${target}${manner}${elapsed}${substance}${result}${timePhrase}${activity}`;
        }
        return thaiText`${c.label}${amount}${target}${manner}${elapsed}${substance}${result}${activity}`;
      }
      if (object) return thaiText`${c.label}${amount}${object}${manner}${elapsed}${substance}${result}`;
      return thaiText`${c.label}${amount}${manner}${elapsed}${substance}${result}`;
    }
    case "object-amount-material": {
      const object = siteRelationObject(c);
      const time = realizeTimeArgument(c);
      const duration = c.duration ? ` ${realizeDurationArgument(c, "")}` : "";
      return thaiText`${c.label}${object}${c.amount ? ` ${c.amount}` : ""}${renderThaiAccompaniment(c, true)}${duration}${time}`;
    }
    case "prime": {
      const object = c.theme ?? c.container;
      const time = realizeTimeArgument(c);
      const fallback = medicationInstructionActionLocaleRealizerConfig(c.realizerConfig, c.locale)?.fallbackObject ?? "";
      return thaiText`${c.label}${object ?? fallback}${c.amount ? ` ${c.amount}` : ""}${c.material ? ` ${c.material}` : ""}${time}`;
    }
    case "amount-duration": {
      const relationTarget = c.activity;
      const relation = relationHasGrammarFeature(c.frame.relation, "activityFallback")
        ? localizeAdviceRelation(c.frame.relation, c.locale) : undefined;
      const base = thaiText`${c.label}${c.manner}${c.amount ? ` ${c.amount}` : ""}${c.duration ? ` ${realizeDurationArgument(c, "นาน ")}` : ""}${renderThaiAccompaniment(c)}`;
      const body = relation && relationTarget ? thaiText`${base}${relation}${relationTarget}` : base;
      const time = realizeTimeArgument(c);
      return time ? thaiText`${body}${time}` : body;
    }
    case "object-duration": {
      const object = joinLocalizedTokens(c.locale, [heldMaterial(c), c.site ? siteRelationObject(c) : c.theme]);
      const time = realizeTimeArgument(c);
      // "For 30 minutes after dialysis" lasts that long; "30 minutes after" only starts there.
      const lasting = cadencePrecedesDuration(c) || c.frame.args.some(arg =>
        arg.role === AdviceArgumentRole.Duration && arg.relation === AdviceRelation.For) && c.frame.args.some(arg =>
        arg.relation === AdviceRelation.Before || arg.relation === AdviceRelation.After);
      const duration = c.duration ? ` ${realizeDurationArgument(c, lasting ? "เป็นเวลา " : "")}` : "";
      return cadencePrecedesDuration(c) ? thaiText`${c.label}${object}${c.manner}${renderThaiAccompaniment(c)}${time}${duration}`
        : thaiText`${c.label}${object}${c.manner}${renderThaiAccompaniment(c)}${duration}${time}`;
    }
    case "object-time": {
      const object = c.theme ?? c.site;
      const time = realizeTimeArgument(c);
      const amount = c.amount ? " " + c.amount : "";
      const site = c.theme && c.site ? thaiText`บริเวณ${c.site}` : "";
      const duration = c.duration ? " " + realizeDurationArgument(c, "") : "";
      return thaiText`${c.label}${object}${c.manner}${amount}${site}${duration}${time}`;
    }
    case "separable-object-relation": {
      const object = c.theme ?? c.site;
      const alias = c.definition?.separableAliases?.find((candidate) =>
        /[\u0E00-\u0E7F]/u.test(candidate.lead + candidate.particle));
      if (!alias) return renderThaiRelationDuration(c);
      const { target, relation, time } = relationDurationContent(c);
      return thaiText`${alias.lead}${object}${alias.particle}${target && thaiText`${relation}${target}`}${time}`;
    }
    case "relation-duration": return renderThaiRelationDuration(c);
    case "leave-duration": {
      const durationArg = c.frame.args.find((arg) => arg.role === AdviceArgumentRole.Duration);
      const time = realizeTimeArgument(c);
      const lead = thaiText`${c.label}${time}`;
      if (durationArg?.conceptId === "overnight" && c.duration) return thaiText`${lead}${c.duration}`;
      return thaiText`${lead}${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""}`;
    }
    case "duration": {
      const object = c.theme ?? (suppressSite(c) ? undefined : c.site);
      // A verb that entails a generic site still keeps a more specific site
      // as a qualifier; retain its full translated label, including laterality.
      const qualifier = !c.theme && object &&
        medicationInstructionActionLocaleRealizerConfig(c.realizerConfig, c.locale)?.suppressSiteConcepts?.length;
      const time = realizeTimeArgument(c);
      return thaiText`${c.label}${qualifier ? ` (${object})` : object}${c.manner}${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""}${time}`;
    }
    case "duration-activity": {
      if (hasRelativeActivityRealization(realizer, c)) return undefined;
      const head = thaiText`${c.label}${c.theme}`;
      const target = c.activity ?? c.substance ?? c.result;
      // "Lie down immediately" keeps its adverb; it has no activity to carry it.
      if (!target) {
        const time = realizeTimeArgument(c);
        return thaiText`${head}${c.duration ? ` ${realizeDurationArgument(c, durationNeedsGovernor(c, true) ? undefined : "")}` : ""}${
          time && !c.timeRelation ? ` ${time}` : time}`;
      }
      if (c.frame.relation) {
        const relation = localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation;
        return relationHasSemanticClass(c.frame.relation, "interval")
          ? thaiText`${head}${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""} ${relation}${target}`
          : thaiText`${head}${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""}${relation}${target}`;
      }
      return thaiText`${head}${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""} ${target}`;
    }
    case "activity": {
      if (hasRelativeActivityRealization(realizer, c)) return undefined;
      const head = thaiText`${c.label}${c.theme}`;
      const base = suppressActivity(c) || !c.activity ? head : thaiText`${head}${c.activity}`;
      return c.duration ? `${base}${realizeDurationArgument(c, "เป็นเวลา ")}` : base;
    }
    default: return undefined;
  }
}

const BODY_SITE_PLURALS: Record<string, string> = {
  foot: "feet",
  goosefoot: "goosefeet",
  index: "indices",
  tooth: "teeth"
};

export function pluralizeBodySiteText(text: string): string {
  const normalized = text.trim();
  const irregular = BODY_SITE_PLURALS[normalized];
  if (irregular) {
    return irregular;
  }
  if (/[^aeiou]y$/i.test(normalized)) {
    return `${normalized.slice(0, -1)}ies`;
  }
  if (/(s|x|z|ch|sh)$/i.test(normalized)) {
    return `${normalized}es`;
  }
  return `${normalized}s`;
}


function renderNominalObject(features: Extract<BodySiteFeatureStructure, { kind: "nominal" }>): string {
  return features.article === "bare" || /^(?:the|both|bilateral)\s+/i.test(features.text)
    ? features.text : `the ${features.text}`;
}

function renderBodySiteObject(
  features: BodySiteFeatureStructure
): string {
  switch (features.kind) {
    case "locative": {
      const surface = getBodySiteRelationRealization(features.relation, "en")?.surface ?? features.relation;
      return `${surface} ${renderBodySiteObject(features.target)}`;
    }
    case "partitive":
      if (features.attributive) {
        const side = features.part.split(/\s+/u)[0] ?? features.part;
        return features.whole.article === "bare"
          ? `${side} ${features.whole.text}`
          : `the ${side} ${features.whole.text}`;
      }
      return `${
        features.part.startsWith("both") || features.part.startsWith("bilateral")
          ? features.part
          : `the ${features.part}`
      } of ${renderNominalObject(features.whole)}`;
    case "nominal":
      return renderNominalObject(features);
  }
}

function featureDisplayText(features: BodySiteFeatureStructure): string {
  switch (features.kind) {
    case "locative":
      return `${features.relation} ${featureDisplayText(features.target)}`;
    case "partitive":
      return features.attributive
        ? `${features.part.split(/\s+/u)[0] ?? features.part} ${features.whole.text}`
        : `${features.part} of ${features.whole.text}`;
    case "nominal":
      return features.text;
  }
}

const EN_CONDITION_PERSISTENCE = /^(.+?)\s+(?:persists?|continues?|remains?)$/iu;
const EN_CONDITION_COURSES: ReadonlyArray<[ConditionCourseChange, RegExp]> = [
  ["not-improves", /^(.+?)\s+(?:does|do)\s+not\s+(?:improve|get\s+better)$/iu],
  ["improves", /^(.+?)\s+(?:improves?|gets?\s+better)$/iu],
  ["returns", /^(.+?)\s+(?:returns?|recurs?|comes?\s+back)$/iu],
  ["begins", /^(.+?)\s+(?:develops?|begins?|starts?|appears?)$/iu],
  ["begins", /^(?:(?:the\s+)?patient|you)\s+develops?\s+(?:an?\s+)?(.+)$/iu],
  ["occurs", /^(.+?)\s+(?:occurs?|happens?|is\s+present)$/iu],
  ["occurs", /^(?:(?:the\s+)?patient|you)\s+(?:feels?|have|has|gets?|are|is|experiences?)\s+(?:an?\s+)?(.+)$/iu]
];
const EN_PERSISTENT_READING = new RegExp(
  "^(.+?)\\s+(?:stays?|remains?)\\s+(" + lexicalClasses.medicationConditionLexicon.operator +
    "\\s*[+-]?(?:\\d|\\.\\d).*)$", "iu"
);

const EN_ADAPTER: InstructionActionLocaleAdapter = {
  locale: "en",
  cadenceAliases: cadence => {
    const alias = cadence.replace(/ daily$/u, " a day");
    return alias !== cadence ? [alias] : [];
  },
  collectiveDose: /\btotal\b|\bcombined\b/iu,
  removeAmountLinker: text => text.replace(/^\s*of\s+/i, ""),
  hasContrastiveNominal: text => /\b(?:new|replacement|another|fresh)\b/i.test(text),
  composeAttributiveSite: (_head, _qualifiers, source) => source,
  bodySiteObject: renderBodySiteObject,
  matchedSiteObject(text, object) {
    const article = /^the\s+/iu.exec(object)?.[0] ?? "";
    const plural = pluralizeBodySiteText(object.slice(article.length));
    return plural.toLowerCase() === text.toLowerCase() ? article + plural : object;
  },
  bodySiteDisplay: featureDisplayText,
  bodySiteNominalModifiers: applyBodySiteNominalModifiersEnglish,
  bodySiteLaterality: (text, laterality) => {
    if (laterality === "both") return `both ${pluralizeBodySiteText(text)}`;
    const article = /^the\s+/iu.exec(text)?.[0] ?? "";
    const nominal = text.slice(article.length);
    // Only registered anatomy licenses placing the side inside its article.
    // Opaque selected wording stays whole, with the inherited side outside it.
    return article && Object.prototype.hasOwnProperty.call(DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey(nominal))
      ? `${article}${laterality} ${nominal}` : `${laterality} ${text}`;
  },
  bodySiteSpatialText(relation, target, kind) {
    const direct = kind === "modifier" ? relation === "above" || relation === "below"
      : ["above", "around", "behind", "below", "beneath", "between", "inside", "near", "outside", "under"].indexOf(relation) >= 0;
    return direct ? `${relation} ${target}` : `${relation} of ${target}`;
  },
  bodySiteRestriction({ restriction, relation, predicateTranslation, conditionTranslation }) {
    const normalized = restriction.predicate.form !== "existential"
      ? predicateTranslation ?? conditionTranslation : undefined;
    return normalized ? `${relation} ${normalized}`
      : restriction.sourceText.trim() || `${relation} ${restriction.predicate.text}`;
  },
  fallbackConceptDisplay: lowerInitial,
  directTime: englishDirectTime,
  withAuthoredDirections: ENGLISH_COURSE.withAuthoredDirections,
  directionQualifier(source) {
    if (/^as\s+directed\s+by\s+\S/iu.test(source)) return "attributed";
    if (/^as\s+directed$/iu.test(source)) return "bare";
  },
  countedObjectNominal(source) {
    const additional = /^(?:another|(?:an?|the|any)\s+(?:extra|additional|further))\s+(.+)$/iu.exec(source);
    if (additional) return { head: additional[1], determiner: "additional" };
    const ordinal = /^(?:an?|the|your)\s+(first|second|third|fourth|fifth)\s+(.+)$/iu.exec(source);
    return ordinal ? { head: ordinal[2], determiner: ordinal[1].toLowerCase() as InstructionObjectOrdinal } : undefined;
  },
  qualifiedObjectNominal(source) {
    const match = /^(your|the|an?|that)\s+(.+)$/iu.exec(source);
    if (!match) return undefined;
    const word = match[1].toLowerCase();
    return { head: match[2], determiner: word === "your" ? "addressee" :
      word === "that" ? "distal" : word === "the" ? "definite" : "indefinite" };
  },
  realizeObjectDeterminer(head, determiner) {
    if (determiner === "restrictive") return `only ${head}`;
    // A site-reference label may already carry its default definite article.
    if (determiner === "distal") return `that ${head.replace(/^(?:the|an?)\s+/iu, "")}`;
    if (determiner === "additional") return `an additional ${head}`;
    if (determiner in THAI_OBJECT_ORDINALS) return `the ${determiner} ${head}`;
    const word = determiner === "addressee" ? "your" : determiner === "definite" ? "the" : "a";
    return `${word} ${head}`;
  },
  selectLexicalRealization(input: InstructionActionRealizationInput & { perTargetSite?: string }) {
    if (input.perTargetSite) input = { ...input, site: input.perTargetSite };
    const finiteLabel = input.frame.modality === undefined && input.frame.polarity !== AdvicePolarity.Negate &&
      localizedValue(input.frame.predicate.i18n, input.locale) === undefined
      ? medicationInstructionActionLocaleRealizerConfig(input.realizerConfig, input.locale)?.finiteUnmodalLabel
      : undefined;
    const transitiveWithhold = (input.theme || input.site || input.amount) &&
      input.frame.predicate.lemma === "withhold-administration" &&
      localizedValue(input.frame.predicate.i18n, input.locale) === undefined &&
      input.label === getMedicationInstructionAction("withhold-administration")?.display
      ? "Withhold" : undefined;
    // A route default on Take is not an assertion about a particular warning.
    // Admit only the frame's own oral coding, governed ingestion complement
    // or registered ingestion verb at the head of its original directive.
    const bareOralProhibition = input.frame.polarity === AdvicePolarity.Negate &&
      !input.selectedObject && !input.theme && !input.site && !input.amount &&
      input.definition?.code === "take" && !hasSelectedActionWording(input.frame, input.locale) &&
      oralTakeEvidence(input.frame, input.definition, input.locale)
      ? "Take by mouth" : undefined;
    const label = stockObjectHead(input, EN_EXPLICIT_OBJECT_HEADS) ?? bareOralProhibition ?? finiteLabel ?? transitiveWithhold ??
      (oralDouble(input) && !input.selectedObject && !input.theme ? "Double the dose by mouth" : undefined);
    const oralTheme = oralDouble(input) && input.theme ? `${input.theme} by mouth` : undefined;
    return label || oralTheme ? { ...input, ...(label ? { label } : {}), ...(oralTheme ? { theme: oralTheme } : {}) } : input;
  },
  render(realizer, c) {
    const text = renderEnglish(realizer, c);
    // A supplied object is the dose being doubled; the route follows it.
    return text && !c.theme && c.selectedObject && oralDouble(c) ? text + " by mouth" : text;
  },
  renderNegated(c: InstructionActionRealizationInput & SelectedTimeInput, completeAction) {
    let object = c.site ?? c.theme ?? c.substance ?? c.material;
    const relationTarget = c.activity ?? c.time;
    const prefix = c.modalityText ? c.modalityText + " not " :
      (c.frame.modality && EN_NEGATED_MODALITY_PREFIX[c.frame.modality]) ?? "Do not ";
    const selectedWording = hasSelectedActionWording(c.frame, c.locale);
    if (completeAction) return prefix + (selectedWording ? completeAction : lowerInitial(completeAction));
    const label = selectedWording ? c.label : c.label.toLowerCase();
    const objectRelation = object ? instructionFrameSiteRelation(c.frame) : undefined;
    if (c.site && !objectRelation &&
        (c.definition?.code === "apply" || c.definition?.code === "reapply")) {
      // Default Site attachment supplies the object phrase; the selected
      // Duration or Activity still composes in the branches below.
      object = `to ${c.site}`;
    }
    if (objectRelation && relationHasGrammarFeature(objectRelation, "negatedObjectAttachment")) {
      const relation = localizeAdviceRelation(objectRelation, c.locale) ?? objectRelation;
      const attachment = negatedAttachmentArguments(c);
      // Keep the explicit theme/relation/target together as selected complements compose.
      object = `${attachment.theme ? `${attachment.theme} ` : ""}${relation} ${attachment.target}`;
    }
    const head = `${prefix}${label}${object ? ` ${object}` : ""}${c.manner ? ` ${c.manner}` : ""}`;
    if (relationTarget && c.frame.relation === AdviceRelation.Without) {
      if (c.timeWasRendered !== undefined && !c.activity && c.time) c.timeWasRendered = true;
      const relation = localizeAdviceRelation(AdviceRelation.Without, c.locale) ?? "without";
      return `${head}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""} ${relation} ${relationTarget}`;
    }
    const temporalRelation = c.activity ? c.selectedActivity?.relation ?? c.frame.relation
      : c.time ? c.timeRelation : c.frame.relation;
    if (relationTarget && relationHasGrammarFeature(temporalRelation, "negatedRelationTarget")) {
      if (!c.activity) {
        const time = c.selectedTime?.quantity ? realizeTimeArgument(c) : retainedRelativeTime(c);
        if (time) return `${head}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""} ${time}`;
      }
      if (c.timeWasRendered !== undefined && !c.activity && c.time) c.timeWasRendered = true;
      const relation = localizeAdviceRelation(temporalRelation, c.locale) ?? temporalRelation;
      const renderedTime = c.activity ? realizeTimeArgument(c) : undefined;
      const localTime = renderedTime ? ` ${renderedTime}` : "";
      return `${head}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}${localTime} ${relation} ${relationTarget}`;
    }
    if (c.time && c.stockDailyCadence) {
      if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
      return head + " " + c.time + (c.duration ? " " + realizeDurationArgument(c, "for ") : "");
    }
    if (c.duration) return `${head} ${realizeDurationArgument(c, "for ")}`;
    const fallback = object === undefined ? c.activity ?? realizeTimeArgument(c) : undefined;
    return `${head}${fallback ? ` ${fallback}` : ""}`;
  },
  applyPositiveModality(text, frame, modalityText) {
    if (!frame.modality) return text;
    const prefix = modalityText ? modalityText + " " : EN_POSITIVE_MODALITY_PREFIX[frame.modality];
    if (!prefix || text.trim().toLowerCase().startsWith(prefix.trim().toLowerCase())) return text;
    return prefix + (hasSelectedActionWording(frame, this.locale) ? text : lowerInitial(text));
  },
  parseConditionPersistence(body) {
    const match = body.match(EN_CONDITION_PERSISTENCE);
    if (match) return { body: match[1].trim(), persists: true };
    const reading = body.match(EN_PERSISTENT_READING);
    return reading ? { body: reading[1] + " " + reading[2], persists: true } : { body, persists: false };
  },
  renderConditionBody(base, conditionForm, persists) {
    if (!persists) return lowerInitial(conditionForm ?? base);
    const subject = /^[A-Z]{2}/u.test(base) ? base : lowerInitial(base);
    return EN_CONDITION_PERSISTENCE.test(base) ? subject : `${subject} persists`;
  },
  renderConditionMeasurement(condition, normalized, preserveAuthoredWording = true) {
    return realizeMedicationMeasurement(condition, ENGLISH_COURSE, preserveAuthoredWording, normalized);
  },
  parseConditionWorsening(body) {
    return body.match(/^(.+?)\s+(?:worsens?|gets? worse)$/iu)?.[1].trim();
  },
  renderConditionWorsening(body) { return `${body} worsens`; },
  parseConditionCourse(body) {
    for (const [change, pattern] of EN_CONDITION_COURSES) {
      const match = pattern.exec(body);
      if (match) return { body: match[1].trim(), change };
    }
    return undefined;
  },
  renderConditionCourse(base, conditionForm, change) {
    if (change === "occurs") return this.renderConditionBody(base, conditionForm, false);
    const subject = lowerInitial(base), plural = /s$/u.test(subject) && !/(?:is|ss)$/u.test(subject);
    return subject + " " + (change === "not-improves" ? plural ? "do not improve" : "does not improve"
      : { begins: "develop", returns: "return", improves: "improve" }[change] + (plural ? "" : "s"));
  },
  parseConditionCircumstance(body) {
    const match = /^(.+?)\s+(?:while|when|on|upon|during)\s+(.+)$/iu.exec(body);
    return match ? { body: match[1], circumstance: match[2] } : undefined;
  },
  renderConditionCircumstance(body, circumstance) { return `${body} while ${circumstance}`; },
  parseConditionResolution(body) {
    const match = body.trim().match(/^(.+?)\s+(resolves?|subsides?)$/iu);
    if (!match) return undefined;
    const subject = match[1].trim();
    const nominalSubject = this.qualifiedObjectNominal?.(subject, "")?.head;
    return { subject, nominalSubject, ...(/^(?:resolve|subside)$/iu.test(match[2]) ? {
      wording: lowerInitial(`${nominalSubject ?? subject} ${match[2]}`)
    } : {}) };
  },
  renderConditionResolution(body, selectedWording) { return selectedWording ?? `${lowerInitial(body)} resolves`; },
  renderCountedAdviceSituation(condition) {
    const count=condition.quantity?.value;
    if (count===undefined) return undefined;
    const noun=condition.conceptId==="missed-contraceptive-pill" ? "contraceptive pill" :
      condition.conceptId==="missed-hormone-tablet" ? "hormone tablet" :
      condition.conceptId==="missed-medication-dose" ? "dose" : undefined;
    if (!noun) return undefined;
    const minimum=condition.quantity?.comparator===">=";
    const consecutive=condition.components?.some(part=>part.role==="qualifier"&&part.text==="consecutive");
    return "you miss "+(minimum?"at least ":"")+count+(consecutive?" consecutive ":" ")+noun+(count!==1?"s":"");
  },
  joinConditionOperands(operator, operands) {
    if (operator === "not") return "not (" + operands[0] + ")";
    const connector = operator === "all" ? " and " : " or ";
    return operands.length > 2 ? operands.slice(0,-1).join(", ") + "," + connector + operands[operands.length-1]
      : operands.join(connector);
  },
  joinConditionLead(lead, body) { return `${lead} ${body}`.trim(); },
  conditionalContinuation(text) {
    const lowered = lowerInitial(text);
    const scoped = /^(?:should|must|may|might|can|could)\b/i.test(lowered) ? `you ${lowered}` : lowered;
    return `, ${scoped}`;
  },
  postposedCondition(text, precedingText) {
    // One closing condition reads on from its clause; a second one keeps its authored lead.
    return " " + (/\b(?:if|when|unless)\b/iu.test(precedingText ?? "") ? text
      : text.replace(/^(?:If|When|Unless|While|Once|Until)\b/u, lead => lead.toLowerCase()));
  },
  durationRange: (low, high, source) => /^between /iu.test(source)
    ? "between " + low + " and " + high : low + " to " + high,
  dependentNegation: /^not\s+\w+ing$/iu,
  sharedProhibition: {
    head: /^(?:(?:do|must|should) not|cannot) /iu,
    list(verbs) {
      const stems = verbs.map(verb => verb === "eat food" ? "eat" : verb);
      return stems.slice(0, -1).join(", ") + (stems.length > 2 ? ", or " : " or ") + stems[stems.length - 1];
    },
  },
  sequenceSeparator(sharedGuard) { return sharedGuard ? ", then " : "; then "; },
  coordinatedAdviceSeparator(moreSiblings) { return moreSiblings ? ", " : " and "; },
  continuationText(text, understood) { return understood ? lowerInitial(text) : text; }
};

function isPatch(unit: string | undefined, args?: readonly AdviceArgument[]): boolean {
  return unit === "patch" || !!args?.some(arg =>
    (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) &&
      (arg.conceptId === "patch" || arg.conceptId === "transdermal-patch"));
}

// Thai selects the stock Apply verb from the already resolved dosage form.
// Explicit labels remain with the caller that selected them.
export function selectThaiApplyLabel(
  actionCode: string | undefined,
  label: string,
  unit?: string,
  args?: readonly AdviceArgument[]
): string | undefined {
  if (actionCode !== "apply" || label !== getMedicationInstructionAction("apply")?.i18n?.th) return undefined;
  const patch = isPatch(unit, args);
  const action = patch ? "apply_patch" : unit === "drop" ? "instill" : undefined;
  return action && getMedicationInstructionAction(action)?.i18n?.th;
}

/** Reuse the registered nominal classes for both site and action realization. */
export function applyBodySiteNominalModifiersEnglish(text: string, modifiers: readonly string[]): string {
  const before: string[] = [], after: string[] = [];
  for (const modifier of modifiers)
    (BODY_SITE_POSTPOSITIVE_MODIFIERS.has(modifier) ? after : before).push(modifier);
  return [...before, text, ...after].join(" ");
}

export function applyBodySiteNominalModifiersThai(
  translatedBase: string,
  modifierWords: readonly string[] | undefined
): string {
  if (!modifierWords?.length) return translatedBase;
  const prefixes: string[] = [], sides: string[] = [], attributes: string[] = [];
  for (const word of modifierWords) {
    if (BODY_SITE_BARE_NOMINAL_PREFIXES.has(word)) {
      const laterality = BODY_SITE_LATERALITIES.find(value => value.textPrefix === word);
      const translated = laterality?.localeSuffixes.th[0] ?? BODY_SITE_BARE_NOMINAL_PREFIX_I18N[word]?.th;
      if (!translated) return translatedBase;
      if (!laterality || !translatedBase.endsWith(translated)) {
        (laterality ? sides : prefixes).push(translated);
      }
    } else if (BODY_SITE_ATTRIBUTIVE_MODIFIERS.has(word)) {
      const translated = BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N[word]?.th;
      if (!translated) return translatedBase;
      attributes.push(translated);
    }
  }
  return prefixes.join("") + translatedBase + sides.join("") + THAI_COURSE.joinList(attributes);
}

/** Stock anatomical inflection belongs to selected Site translations.
 * Keep it separate from the registered adapter's public capabilities. */
type SiteTranslationWording = Pick<InstructionActionLocaleAdapter, "bodySiteLaterality" | "bodySiteNominalModifiers">;
const thaiTotalDosePrefix = lexicalClasses.totalDosePrefixes.th.join("");
const THAI_SITE_TRANSLATION_WORDING: SiteTranslationWording = {
  bodySiteNominalModifiers: applyBodySiteNominalModifiersThai,
  bodySiteLaterality(text, laterality) {
    // Apply the registered suffix only to a known Thai nominal. A supplied
    // complete phrase remains authoritative even beside a broader Coding.
    let head = text, tail = "";
    for (const word of BODY_SITE_POSTPOSITIVE_MODIFIERS) {
      const ending = BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N[word]?.th;
      if (ending && text.endsWith(ending)) {
        head = text.slice(0, -ending.length).trim();
        tail = text.slice(head.length);
        break;
      }
    }
    const nominal = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(head)];
    const translated = nominal?.i18n?.th;
    if (!nominal?.coding || !translated) return text;
    const suffix = BODY_SITE_LATERALITIES.find(side => side.textPrefix === laterality)?.localeSuffixes.th[0];
    return translated + (suffix && !translated.endsWith(suffix) ? suffix : "") + tail;
  },
};

/** A registered hook keeps the actual adapter as its receiver. An explicit
 * opt-out or a different nominal provider never inherits stock inflection. */
export function siteTranslationWording(
  adapter: InstructionActionLocaleAdapter
): SiteTranslationWording | undefined {
  if ("bodySiteLaterality" in adapter) return adapter.bodySiteLaterality ? adapter : undefined;
  return adapter.locale === TH_ADAPTER.locale && adapter.bodySiteNominalModifiers === applyBodySiteNominalModifiersThai
    ? THAI_SITE_TRANSLATION_WORDING : undefined;
}

/** An empty provider response leaves a known modifier to the language
 * pack. Preserve the provider's receiver and any complete supplied label. */
export function selectedSiteModifierText(
  adapter: InstructionActionLocaleAdapter, head: string, modifiers: readonly string[]
): string | undefined {
  const supplied = adapter.bodySiteNominalModifiers?.(head, modifiers);
  if (supplied?.trim()) return supplied;
  const stock = adapter.locale === TH_ADAPTER.locale ? TH_ADAPTER
    : adapter.locale === EN_ADAPTER.locale ? EN_ADAPTER : undefined;
  return stock?.bodySiteNominalModifiers?.(head, modifiers);
}

const TH_ADAPTER: InstructionActionLocaleAdapter = {
  locale: "th",
  collectiveDose: /รวม(?:กัน|ทั้งหมด)?/u,
  bodySiteNominalModifiers: applyBodySiteNominalModifiersThai,
  composeAttributiveSite: (head, qualifiers) => `${head}ที่${qualifiers.join("และ")}`,
  bodySiteRestriction({ restriction, relation, predicateTranslation, conditionTranslation, symptomTranslation }) {
    const predicate = restriction.predicate;
    const localized = predicateTranslation ?? conditionTranslation ?? symptomTranslation ??
      (/^[\u0E00-\u0E7F]/u.test(predicate.text.trim()) ? predicate.text.trim() : undefined);
    const lead = predicate.form === "existential" && localized !== conditionTranslation &&
      !localized?.startsWith("มี") ? "มี" : "";
    return localized ? `${relation}${lead}${localized}` : undefined;
  },
  prefersAuthoredAction(frame, locale, translateArgument) {
    // Thai holds the breath (กลั้น) or withholds a medicine (งด). Any other hold keeps its source.
    if (frame.predicate.lemma === "hold" && frame.predicate.semanticClass === "retain" && frame.sourceText &&
        !withholdsNamedMedicine(frame) && frame.args.some(argument => !argument.relation &&
          (argument.role === AdviceArgumentRole.Material || argument.role === AdviceArgumentRole.Object && !argument.conceptId))) return true;
    return frame.args.some(argument => {
      if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme) return false;
      if (argument.quantity || localizedValue(argument.i18n, locale)) return false;
      const source = (argument.text ?? argument.normalized ?? "").trim();
      if (!source || !/[A-Za-z]/u.test(source) || inferMedicationLocale(source, "en") === "th") return false;
      // "Hold insulin 1 hour before dialysis" keeps its event when the frame does not hold it.
      if (stopsOrWithholds(frame.predicate.lemma) && !argumentsReachSourceEnd(frame)) return true;
      // Thai directions name a medicine in its own script: "หยุดใช้ aspirin".
      if (/^[A-Za-z][\w-]*$/u.test(source) && frame.args.length > 1 && stopsOrWithholds(frame.predicate.lemma) &&
          argumentsReachSourceEnd(frame)) return false;
      // A direct object can be retained by name without assuming it is medication.
      if (frame.predicate.semanticClass === "withhold-administration" && !argument.relation &&
          !argument.conceptId && frame.args.length === 1 && mealQualifiedObject(source)) return false;
      // So does the order that gives it: "รับประทาน metformin วันละครั้ง".
      if (frame.predicate.semanticClass === "administration" && !argument.relation &&
          /^(?!(?:it|them|this|that|one|as|care)\b)[A-Za-z][\w-]*(?:\s[\w-]+){0,3}$/iu.test(source)) return false;
      return translateArgument(argument, locale) === (argument.normalized ?? argument.text);
    });
  },
  governedTimeLabel(source, concept) {
    const head = concept.i18n?.th;
    return !!head && source !== head && source === thaiTimeHead(head);
  },
  removeAmountLinker: text => {
    const value = text.trim();
    return value.endsWith(thaiTotalDosePrefix) ? value.slice(0, -thaiTotalDosePrefix.length) : value;
  },
  directTime: thaiDirectTime,
  withAuthoredDirections: THAI_COURSE.withAuthoredDirections,
  directionQualifier(source) {
    if (/^ตามคำแนะนำ\s*ของ\s*\S/u.test(source)) return "attributed";
    if (source === "ตามคำแนะนำ") return "bare";
  },
  qualifiedObjectNominal(source, actionHead) {
    const distal = /^(.+?)\s*นั้น$/u.exec(source);
    if (distal) return { head: distal[1].trim(), determiner: "distal" };
    const match = /^(.*?)\s*ของ\s*คุณ$/u.exec(source);
    if (!match) return undefined;
    if (match[1]) return { head: match[1], determiner: "addressee" };
    const head = "แพทย์";
    return actionHead.endsWith(head) ? { head, determiner: "addressee", incorporatedHeadLength: head.length } : undefined;
  },
  realizeObjectDeterminer(head, determiner) {
    if (determiner === "restrictive") return `เฉพาะ${head}`;
    // A numbered or extra dose is a time the medicine is given, not its strength.
    if (determiner === "additional") return `${head === "ขนาดยา" ? "ยา" : head}เพิ่มอีก`;
    const ordinal = THAI_OBJECT_ORDINALS[determiner as InstructionObjectOrdinal];
    if (ordinal) return `${head === "ขนาดยา" ? "ยาครั้ง" : head}${ordinal}`;
    return determiner === "distal" ? `${head}นั้น` : determiner === "addressee" ? `${head}ของคุณ` : head;
  },
  selectLexicalRealization(input: InstructionActionRealizationInput & { perTargetSite?: string }) {
    if (input.perTargetSite) input = { ...input, label: input.label + input.perTargetSite, site: undefined };
    // Whole-unit manner agrees with the already typed dosage form.
    // For solid tablets/capsules, use the registered Thai unit classifier;
    // no English token matching and no new quantity is inferred.
    const whole = input.frame.args.some((arg) =>
      arg.role === AdviceArgumentRole.Manner && arg.conceptId === "whole"
    );
    const unit = input.frame.args.find((arg) =>
      arg.role === AdviceArgumentRole.Amount && arg.quantity
    )?.quantity?.unit;
    let classifier: string | undefined;
    if (whole) {
      const heads = input.selectedObject?.components?.filter(component => component.role === "head");
      const headCoding = heads?.length === 1 ? heads[0].coding : undefined;
      const nominal = input.selectedObject?.conceptId ?? (headCoding?.code
        ? getMedicationInstructionConcept(headCoding.code, headCoding.system)?.code : undefined);
      const solidUnit = unit === "tab" || unit === "cap" ? unit
        : nominal === "medication-tablet" ? "tab"
          : nominal === "medication-capsule" ? "cap" : undefined;
      classifier = solidUnit && INSTRUCTION_QUANTITY_UNIT_LABELS.get(solidUnit)?.locales?.th?.one;
    }
    const patchLabel = selectThaiApplyLabel(input.frame.predicate.lemma, input.label, unit, input.frame.args);
    const label = stockObjectHead(input, TH_EXPLICIT_OBJECT_HEADS) ??
      (oralDouble(input) ? "รับประทานเพิ่มเป็นสองเท่า" : patchLabel);
    const realized = classifier || label
      ? { ...input, ...(classifier ? { manner: `ทั้ง${classifier}` } : {}), ...(label ? { label } : {}) }
      : input;
    if (realized.frame.predicate.semanticClass === "withhold-administration" &&
        realized.label === "งดยา") {
      // Avoid "งดยายา..." when the named dose already starts with ยา.
      if (realized.theme?.startsWith("ยา")) return { ...realized, label: "งด" };
      // "งดยา" already names the dose, so a generic dose object adds nothing.
      const nominals = realized.frame.args.filter(argument => argument.role === AdviceArgumentRole.Object ||
        argument.role === AdviceArgumentRole.Theme);
      // A withheld meal or food is not medication: "งดอาหารเช้า".
      if (nominals.length === 1 && (NON_MEDICATION_WITHHELD.has(nominals[0].conceptId ?? "") ||
          !nominals[0].conceptId && !nominals[0].quantity && mealQualifiedObject(nominals[0].text)))
        return { ...realized, label: "งด" };
      // A qualified dose ("the morning dose") keeps its own wording.
      if (nominals.length === 1 && !nominals[0].quantity && realized.theme === "ขนาดยา")
        return { ...realized, theme: undefined };
    }
    const action = realized.definition?.code;
    if (action === "keep" && realized.theme?.startsWith("ให้ห่าง")) return { ...realized, label: "เก็บ" };
    if (action === "hold" && realized.label === "กลั้น" && realized.frame.args.length === 1 &&
        realized.frame.args[0].role === AdviceArgumentRole.Duration &&
        /^(?:d|wk|mo|a)$/u.test(realized.frame.args[0].quantity?.unit ?? "")) return { ...realized, label: "งดยา" };
    if (action === "hold" && realized.label === "กลั้น" && !realized.frame.args.some(argument =>
      argument.role !== AdviceArgumentRole.Time && argument.role !== AdviceArgumentRole.Condition &&
      argument.role !== AdviceArgumentRole.Activity)) return { ...realized, label: "งดยา" };
    if (action === "wear" && realized.theme && realized.label === getMedicationInstructionAction(action)?.i18n?.th &&
        !isPatch(unit, input.frame.args))
      return { ...realized, label: "สวม" };
    // Withholding a named medicine is งด. กลั้น belongs to the breath.
    if (action === "hold" && realized.label === "กลั้น" && withholdsNamedMedicine(realized.frame))
      return { ...realized, label: "งด" };
    if (action === "stop" && realized.theme && realized.activity && !realized.selectedActivity?.relation &&
        !realized.selectedActivity?.quantity && realized.activity.startsWith("การ")) {
      return { ...realized, label: "หยุด", theme: thaiText`${realized.activity}ด้วย${realized.theme}`, activity: undefined };
    }
    if (action === "stop" && realized.label === "หยุดใช้" && realized.theme?.startsWith("การ")) {
      // An activity is stopped, not used: "หยุดดื่ม", "หยุดการรักษา".
      const activity = realized.frame.args.find(argument => argument.role === AdviceArgumentRole.Object);
      const verb = getMedicationInstructionAction(activity?.text ?? "")?.i18n?.th;
      return { ...realized, label: "หยุด", theme: verb && realized.theme === "การ" + verb ? verb : realized.theme };
    }
    if (action === "double" && realized.theme && realized.label === "เพิ่มเป็นสองเท่า")
      return { ...realized, label: thaiText`เพิ่ม${realized.theme}เป็นสองเท่า`, theme: undefined, selectedObject: undefined };
    if (action === "miss" && realized.label === "ขาด") {
      // Missing a meal is going without food; missing a dose is going without medicine.
      if (realized.frame.args.some(argument => NON_MEDICATION_WITHHELD.has(argument.conceptId ?? "")))
        return { ...realized, label: "งด" };
      if (realized.theme === "ขนาดยา") return { ...realized, theme: "ยา" };
    }
    // Food and drink are left out (งด); sunlight is kept away from.
    if (action === "avoid" && realized.label === "งด" && /^(?:แสง|การตากแดด)/u.test(realized.theme ?? ""))
      return { ...realized, label: "หลีกเลี่ยง" };
    if (action === "close" && realized.theme && realized.label.endsWith(realized.theme))
      return { ...realized, theme: undefined, selectedObject: undefined };
    if (action === "touch" && realized.theme && realized.site)
      return { ...realized, label: thaiText`ให้${realized.theme}สัมผัส${realized.site}`, theme: undefined, site: undefined, selectedObject: undefined };
    if (realized.frame.predicate.semanticClass !== "avoidance" || !realized.site) return realized;
    return {
      ...realized,
      label: "หลีกเลี่ยง",
      site: realized.site.startsWith("บริเวณ") ? realized.site : `บริเวณ${realized.site}`
    };
  },
  render: renderThai,
  renderNegated(c: InstructionActionRealizationInput & SelectedTimeInput, completeAction) {
    let object = c.site ?? c.theme ?? c.substance ?? c.material;
    const relationTarget = c.activity ?? c.time;
    const prefix = c.modalityText
      ? c.frame.modality === AdviceModality.Must ? c.modalityText + "ไม่" : "ไม่" + c.modalityText
      : thaiNegatedModalityPrefix(c.frame);
    if (completeAction) return thaiText`${prefix}${completeAction}`;
    const objectRelation = object ? instructionFrameSiteRelation(c.frame) : undefined;
    if (objectRelation && relationHasGrammarFeature(objectRelation, "negatedObjectAttachment")) {
      const relation = localizeAdviceRelation(objectRelation, c.locale) ?? objectRelation;
      const attachment = negatedAttachmentArguments(c);
      object = thaiText`${attachment.theme}${relation}${attachment.target}`;
    }
    const occasion = !objectRelation && !relationTarget ? thaiRelatedOccasion(c) : undefined;
    if (occasion) object = thaiText`${occasion.object}${occasion.phrase}`;
    // Manner describes the action, not the place: "ห้ามทาบางๆ บนผิวหนัง".
    const placeOnly = object !== undefined && objectRelation !== undefined && !c.theme;
    const head = placeOnly && c.manner ? joinLocalizedTokens("th", [thaiText`${prefix}${c.label}${c.manner}`, object])
      : thaiText`${prefix}${c.label}${object}${c.manner}`;
    if (relationTarget && c.frame.relation === AdviceRelation.Without) {
      if (c.timeWasRendered !== undefined && !c.activity && c.time) c.timeWasRendered = true;
      const relation = localizeAdviceRelation(AdviceRelation.Without, c.locale) ?? "โดยไม่";
      return thaiText`${head}${realizeDurationArgument(c, "เป็นเวลา ")}${relation}${relationTarget}`;
    }
    const temporalRelation = c.activity ? c.selectedActivity?.relation ?? c.frame.relation
      : c.time ? c.timeRelation : c.frame.relation;
    if (relationTarget && relationHasGrammarFeature(temporalRelation, "negatedRelationTarget")) {
      if (!c.activity) {
        const time = c.selectedTime?.quantity ? realizeTimeArgument(c) : retainedRelativeTime(c);
        if (time) return thaiText`${head}${realizeDurationArgument(c, "เป็นเวลา ")}${time}`;
      }
      if (c.timeWasRendered !== undefined && !c.activity && c.time) c.timeWasRendered = true;
      const relation = localizeAdviceRelation(temporalRelation, c.locale) ?? temporalRelation;
      const localTime = c.activity ? realizeTimeArgument(c) ?? "" : "";
      return thaiText`${head}${realizeDurationArgument(c, "เป็นเวลา ")}${localTime}${relation}${relationTarget}`;
    }
    if (c.time && c.stockDailyCadence) {
      if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
      return head + c.time + (c.duration ? " " + realizeDurationArgument(c, "เป็นเวลา ") : "");
    }
    if (c.duration) return thaiText`${head}${realizeDurationArgument(c, "เป็นเวลา ")}`;
    const fallback = object === undefined ? c.activity ?? realizeTimeArgument(c) : undefined;
    return thaiText`${head}${fallback}`;
  },
  applyPositiveModality(text, frame, modalityText) {
    if (!frame.modality) return text;
    const prefix = modalityText ?? TH_POSITIVE_MODALITY_PREFIX[frame.modality];
    if (!prefix || text.trim().toLowerCase().startsWith(prefix.trim().toLowerCase())) return text;
    return thaiText`${prefix}${text}`;
  },
  parseConditionPersistence(body) {
    return /^ยัง/u.test(body)
      ? { body: body.replace(/^ยัง/u, "").trim(), persists: true }
      : { body, persists: false };
  },
  renderConditionBody(base, conditionForm, persists) {
    const body = conditionForm ?? base;
    return persists ? thaiText`ยัง${body}` : body;
  },
  frontedPersistence(text, lead, timing) {
    const head = lead + "ยัง";
    return text.startsWith(head) && text.endsWith(timing) && text.length > head.length + timing.length
      ? thaiText`${lead}${timing}แล้ว${text.slice(lead.length, -timing.length).trim()}` : undefined;
  },
  renderConditionMeasurement(condition, normalized, preserveAuthoredWording = true) {
    return realizeMedicationMeasurement(condition, THAI_COURSE, preserveAuthoredWording, normalized);
  },
  parseConditionWorsening(body) {
    return body.match(/^(.+?)(?:มากขึ้น|แย่ลง)$/u)?.[1].trim();
  },
  renderConditionWorsening(body) { return thaiText`${body}มากขึ้น`; },
  parseConditionCourse(body) {
    const improved = /^(?:อาการ)?(.+?)(ไม่)?ดีขึ้น$/u.exec(body);
    if (improved) return { body: improved[1].trim(), change: improved[2] ? "not-improves" : "improves" };
    const lead = /^(เริ่ม|กลับมา)\s*(.+)$/u.exec(body);
    return lead ? { body: lead[2], change: lead[1] === "เริ่ม" ? "begins" : "returns" } : undefined;
  },
  renderConditionCourse(base, conditionForm, change) {
    const form = conditionForm ?? base;
    return change === "occurs" ? form : change === "begins" ? thaiText`เริ่ม${form}` : change === "returns" ? thaiText`กลับมา${form}`
      : thaiText`${base.startsWith("อาการ") ? "" : "อาการ"}${base}${change === "improves" ? "ดีขึ้น" : "ไม่ดีขึ้น"}`;
  },
  parseConditionCircumstance(body) {
    const match = /^(.+?)\s*(?:ขณะ|เวลา|ตอน)\s*(.+)$/u.exec(body);
    return match ? { body: match[1], circumstance: match[2] } : undefined;
  },
  renderConditionCircumstance(body, circumstance) { return thaiText`${body}ขณะ${circumstance}`; },
  parseConditionResolution(body) {
    const match = body.trim().match(/^(.+?)(?:จะ)?หาย$/u);
    if (!match) return undefined;
    const subject = match[1].trim();
    return { subject, nominalSubject: subject.startsWith("อาการ") ? subject.slice("อาการ".length).trim() : undefined };
  },
  renderConditionResolution(body) { return (body.startsWith("อาการ") ? body : "อาการ" + body) + "จะหาย"; },
  renderCountedAdviceSituation(condition) {
    const count=condition.quantity?.value;
    if(count===undefined)return undefined;
    const noun=condition.conceptId==="missed-contraceptive-pill" ? "ยาเม็ดคุมกำเนิด" :
      condition.conceptId==="missed-hormone-tablet" ? "ยาเม็ดฮอร์โมน" :
      condition.conceptId==="missed-medication-dose" ? "ยา" : undefined;
    if(!noun)return undefined;
    const consecutive=condition.components?.some(part=>part.role==="qualifier"&&part.text==="consecutive");
    return "ลืม"+noun+(condition.quantity?.comparator===">="?"ตั้งแต่ ":" ")+count+
      (condition.conceptId==="missed-medication-dose"?" ครั้ง":" เม็ด")+(consecutive?"ติดต่อกัน":"");
  },
  joinConditionOperands(operator, operands) {
    return operator === "not" ? "ไม่ (" + operands[0] + ")"
      : operands.join(operator === "all" ? " และ " : " หรือ ");
  },
  joinConditionLead(lead, body) { return thaiText`${lead}${body}`.trim(); },
  conditionalContinuation(text, imperative, precedingText) {
    const continuation = thaiText`${imperative && !text.trim().startsWith("ให้") ? "ให้" : ""}${text}`;
    const tail = precedingText?.trim();
    return tail && (!/[\u0E00-\u0E7F]$/u.test(tail) || /^\S*แล้วยัง/u.test(tail)) ? " " + continuation
      : joinThaiConstituents(tail ?? "", continuation).slice(tail?.length ?? 0);
  },
  postposedCondition(text, precedingText) {
    // A Latin fallback action, clock or opaque material at the tail still
    // needs a word boundary before the Thai condition.
    return inferMedicationLocale(text.charAt(0), "en") === "th" &&
      (precedingText === undefined || /[\u0E00-\u0E7F]$/u.test(precedingText) && !precedingText.endsWith("ครั้ง") &&
        // A cadence or measured amount closes its phrase ("กลืน 1 เม็ด ถ้า…"); a time runs on ("หลัง 2 ชั่วโมงถ้า…").
        !/\d\s(?!(?:วินาที|นาที|ชั่วโมง|วัน|สัปดาห์|เดือน|ปี)$)[\u0E00-\u0E7F]+$/u.test(precedingText))
      ? text : ` ${text}`;
  },
  dependentNegation: /^ไม่(?!ควร|สามารถ)/u,
  durationRange: (low, high) => low + " ถึง " + high,
  sharedProhibition: {
    head: /^(?:ห้าม|ไม่ควร|ไม่สามารถ)/u,
    list: verbs => verbs.slice(0, -1).join(", ") + "หรือ" + verbs[verbs.length - 1],
  },
  sequenceSeparator() { return " จากนั้น"; },
  coordinatedAdviceSeparator(moreSiblings) { return moreSiblings ? " " : " และ"; },
  continuationText(text) { return text; }
};

registerInstructionActionLocaleAdapter(EN_ADAPTER);
registerInstructionActionLocaleAdapter(TH_ADAPTER);
