import {EN_EVENT_POSITION_TERMS,TH_EVENT_POSITION_TERMS} from "./locales/event-terms";
import { resolveCourseLanguage } from "./localization-registry";
import { hasRegisteredWeekdayForm, isRecurringWeekdayForm, localizedWeekdayArgument } from "./weekday-wording";
import { realizeMedicationMeasurement } from "./measurement-wording";
import { mapPeriodUnitLabel, mapIntervalUnit } from "./timing-period";
import { SNOMED_SYSTEM } from "./snomed";
import { conditionAspectBody, finiteConditionAffix, type MedicationConditionAspects } from "./condition-morphology";
import { completeClockWindowWording, hasRetainedClockOptions, retainedClockOption } from "./clock-option";
import { isElapsedRepeatReference, isReciprocalManner } from "./instruction-concept-terminology";
import { getInstructionActionLocaleAdapter, getNativeInstructionActionLocaleAdapter,
  nativeInstructionActionLocales, hasRegisteredInstructionActionWording,
  hasRegisteredInstructionActionSourcePreference, registerNativeInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { getPrimitiveTranslation } from "./fhir-translations";
import { ACTION_DIRECTIVE_PREFIXES, ALTERNATE_INTERVAL_QUANTITIES, EVERY_INTERVAL_TOKENS_DATA, FREQUENCY_ADVERB_UNITS_DATA, LIST_SEPARATORS, coordinationConnectorKind, weeklyWeekdayFromSurface,
  eventRelativeTimeAt, clinicalDurationAt, elapsedDurationInUnit } from "./hpsg/lexical-classes";
import { quantityOnlyInstructionArgument, selectedActionSiteRelation } from "./action-complements";
import { applyBodySiteNominalModifiersEnglish, pluralizeBodySiteText } from "./body-site-nominal";
import type { BodySiteFeatureStructure } from "./body-site-grammar";
import { getMedicationInstructionAction, medicationInstructionActionLocaleRealizerConfig } from "./instruction-action-terminology";
import { localizedSiteAttributePrecedes, BODY_SITE_POSTPOSITIVE_MODIFIERS, BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N, BODY_SITE_ATTRIBUTIVE_MODIFIERS,
  BODY_SITE_BARE_NOMINAL_PREFIX_I18N, BODY_SITE_BARE_NOMINAL_PREFIXES,
  INSTRUCTION_QUANTITY_UNIT_LABELS, ACTION_COORDINATION_CONNECTOR_I18N, eventTimingExpressionAt, parseClockAt, relativeNoonAt, CLOCK_LEAD_TOKENS, normalizeTokenLower } from "./hpsg/lexical-classes";
import { applyLocaleLexicon } from "./lexer/locale";
import { classifyLexKind, scanSurfaceTokens } from "./lexer/surface";
import { LexKind, SurfaceTokenKind } from "./lexer/token-types";
import { BODY_SITE_LATERALITIES, DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey, routeCodeFromCodings, TIMING_ABBREVIATIONS, WORD_FREQUENCIES } from "./maps";
import {
  getAdviceRelationDefinition,
  getRelationSplitPrefixes,
  getBodySiteRelationRealization,
  getUniqueAdviceRelationByGrammarFeature,
  localizeAdviceRelation,
  relationHasGrammarFeature,
  relationHasSemanticClass,
  resolveActionRelationSurfaceByGrammarFeature, resolveActionRelationSurface, resolveEventOffsetRelationSurface
} from "./relation-terminology";
import { baseLanguageTag, localizedConfig, localizedValue, quantityComparatorText, type CourseLanguage } from "./localization";
import { getQuantityDurationUnit } from "./unit-lexicon";
import { inferMedicationLocale } from "./locale-detection";
import { hasStandardTimingSystem, isStandardTimingCoding } from "./timing-coding";
import { joinLocalizedTokens, localizedTimeArgument, registeredTimeArgument, registeredCadenceArgument, matchesCadenceArgument, localizedCadenceArgument, localeRealizationProfile } from "./locale-realization";
import { isAuthoredMeasuredTime, medicationDoseSlotQualifier, resolveMedicationInstructionConcept, getMedicationInstructionConcept, argumentFromConceptDefinition } from "./instruction-concept-terminology";
import { ENGLISH_COURSE } from "./locales/course/en";
import { THAI_COURSE } from "./locales/course/th";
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
  type FhirCoding,
  MedicationInstructionActionRealizer
} from "./types";

export interface InstructionActionRealizationInput {
  frame: AdviceFrame;
  /** The complete supplied body already carries its own prohibition. */
  completeActionNegated?: true;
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
  selectedManner?: AdviceArgument;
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

export type InstructionObjectDeterminer = "definite" | "indefinite" | "addressee" | "distal" | "restrictive" |
  "another" | "other" | "different" | "proximal";

type OriginalObjectQualifier={readonly locale?:string;readonly surface:string;readonly value:InstructionObjectDeterminer;readonly order:"before"|"after"};
const englishObjectReferenceForms:readonly OriginalObjectQualifier[]=[{surface:"another",value:"another",order:"before"},{surface:"the other",value:"other",order:"before"},
    {surface:"this",value:"proximal",order:"before"},{surface:"a different",value:"different",order:"before"},{surface:"different",value:"different",order:"before"},
    {surface:"your",value:"addressee",order:"before"},{surface:"that",value:"distal",order:"before"}];
const thaiObjectReferenceForms:readonly OriginalObjectQualifier[]=[{surface:"อีกตัว",value:"another",order:"after"},{surface:"ชนิดอื่น",value:"different",order:"after"},
    {surface:"นี้",value:"proximal",order:"after"},{surface:"นั้น",value:"distal",order:"after"},{surface:"ของคุณ",value:"addressee",order:"after"},{surface:"ของ คุณ",value:"addressee",order:"after"}];
const stockObjectReferenceForms=[...englishObjectReferenceForms.map(f=>({...f,locale:"en"})),...thaiObjectReferenceForms.map(f=>({...f,locale:"th"}))];
function selectedReferenceEdge(source:string,forms:readonly OriginalObjectQualifier[],separate:boolean){
 const normalized=source.replace(/\s+/gu," "),folded=normalized.toLowerCase();
 for(const {surface,value,order} of forms){
  if(order==="before"?!folded.startsWith(surface):!folded.endsWith(surface))continue;
  const rest=order==="before"?normalized.slice(surface.length):normalized.slice(0,-surface.length);
  if(separate&&!/^\s/u.test(rest))continue;
  const head=rest.trim();if(!head)continue;
  const productReference=value==="another"||value==="other"||value==="different"||value==="proximal";
  return {head,determiner:value,...(productReference?{productReference:true as const}:{})};
 }
}
export interface InstructionActionLocaleAdapter {
  locale: string;
  // A language can select its verb form from an already typed complement.
  selectLexicalRealization?(input: InstructionActionRealizationInput): InstructionActionRealizationInput;
  /** Finite lexical reference markers. The selected nominal, never the word
   * alone, gives them an object to qualify. */
  objectReferenceForms?: readonly OriginalObjectQualifier[];
  /** Select a registered noun under a local determiner. A lexical action
   * compound can already contain the noun at the end of its matched head. */
  qualifiedObjectNominal?(source: string, actionHead: string): {
    head: string; determiner: InstructionObjectDeterminer; productReference?: boolean; incorporatedHeadLength?: number;
  } | undefined;
  realizeObjectDeterminer?(head: string, determiner: InstructionObjectDeterminer): string;
  /** License a direction qualifier as a separate complement of the action. */
  directionQualifier?(source: string): "bare" | "attributed" | undefined;
  render(realizer: MedicationInstructionActionRealizer, input: InstructionActionRealizationInput): string | undefined;
  renderNegated(input: InstructionActionRealizationInput, completeAction?: string): string;
  applyPositiveModality(text: string, frame: AdviceFrame, modalityText?: string): string;
  /** Owning lexical edges shared by recognition and condition endpoint selection. */
  conditionAspects?: MedicationConditionAspects;
  parseConditionPersistence(body: string): { body: string; persists: boolean };
  renderConditionBody(base: string, conditionForm: string | undefined, persists: boolean): string;
  /** False suppresses authored source already covered by the selected condition translation. */
  renderConditionMeasurement?(condition: Extract<MedicationCondition, { kind: "measurement" }>,
    normalized?: string, preserveAuthoredWording?: boolean): string;
  parseConditionWorsening?(body: string): string | undefined;
  renderConditionWorsening?(body: string): string;
  /** Selected symptom subject and its resolution, without assigning a composite code. */
  parseConditionResolution?(body: string): { subject: string; nominalSubject?: string; wording?: string } | undefined;
  renderConditionResolution?(body: string, selectedWording?: string): string;
  renderCountedAdviceSituation?(condition: AdviceArgument): string | undefined;
  joinConditionOperands?(operator: "all" | "any" | "not", operands: string[]): string;
  joinConditionLead(lead: string, body: string): string;
  conditionalContinuation(text: string, imperative: boolean, precedingText?: string): string;
  postposedCondition(text: string, precedingText?: string): string;
  sequenceSeparator(sharedGuard?: boolean, implicit?: boolean, sameAuthoredClause?: boolean): string;
  coordinatedAdviceSeparator?(moreSiblings?: boolean): string;
  /** Keeps an explicit affirmative alternative outside a preceding prohibition. */
  affirmativeAlternativePrefix?: string;
  continuationText(text: string, understood: boolean): string;
  withAuthoredDirections?(current: string, source: string): string;
  /** The end of a Time interval can take a different governor from a predicate. */
  /** Civil day noun, distinct from the word introducing a clock or activity. */
  civilDayIntroducer?:string;
  untilPoint?: Readonly<{ clock: string; event: string }>;
  /** Return undefined to retain an explicit relation for an unrecognized Time. */
  directTime?(time: string, selected?: AdviceArgument, relation?: AdviceRelation, locale?: string): string | undefined;
  /** A complete original event position with its governor already expressed. */
  eventPositionTerms?: Readonly<Partial<Record<EventTiming,string>>>;
  /** Wording for a typed meal qualification beside an authored clock. */
  mealInstruction?(events: readonly EventTiming[], defaultText: string): string | undefined;
  /** Language-owned completeness decision for an opaque nominal complement.
   * The graph retains responsibility for polarity, modality and source scope. */
  prefersAuthoredAction?(frame: AdviceFrame, locale: string,
    translateArgument: (argument: AdviceArgument, locale: string) => string): boolean;
  fallbackConceptDisplay?(display: string): string;
  removeAmountLinker?(text: string): string;
  hasContrastiveNominal?(text: string): boolean;
  /** Order and realize a registered material modifier in a nominal. */
  materialQualifier?: {
    position: "before" | "after";
    compose(head: string, modifier: string, partitive?: boolean): string;
  };
  composeAttributiveSite?(head: string, qualifiers: readonly string[], source: string): string;
  /** Realize registered nominal modifiers outside a translated anatomical head. */
  bodySiteNominalModifiers?(head: string, modifiers: readonly string[]): string;
  /** Registered wording for an already recognized anatomy; this does not admit input aliases. */
  bodySiteTranslation?(text: string, code?: string): string | undefined;
  bodySiteRestriction?(input: BodySiteRestrictionRealizationInput): string | undefined;
  bodySiteObject?(features: BodySiteFeatureStructure): string;
  /** Realize the number of an already selected incorporated anatomical nominal. */
  matchedSiteObject?(text: string, object: string): string;
  bodySiteDisplay?(features: BodySiteFeatureStructure): string;
  bodySiteLaterality?(text: string, laterality: "left" | "right" | "both"): string;
  bodySiteSpatialText?(relation: string, target: string, kind: "locative" | "modifier"): string;
}

function temporalInstructionLabel(text: string): string {
  return text.trim().replace(/[.!?。]+$/u, "").trim();
}

/** A complete registered governor can introduce the same selected Time head.
 * The whole remaining nominal must match; additional authored qualifiers stay intact. */
function isRegisteredTemporalInstructionText(
  text: string, concept: MedicationInstructionConceptDefinition
): boolean {
  const label = temporalInstructionLabel(text);
  const exact = resolveMedicationInstructionConcept(label);
  return exact ? exact === concept : isGovernedTemporalInstructionText(label, concept);
}

function isGovernedTemporalInstructionText(
  text: string, concept: MedicationInstructionConceptDefinition
): boolean {
  const source = text.trim(), boundary = source.search(/\s/u);
  if (boundary < 0) return false;
  const relation = resolveActionRelationSurfaceByGrammarFeature(source.slice(0, boundary), "timeComplement");
  return relationHasGrammarFeature(relation, "directTimeRealization") &&
    resolveMedicationInstructionConcept(source.slice(boundary).trim()) === concept;
}

/** A supplied display label covers only the same complete Time. Ignore
 * sentence-final punctuation, never a decimal, internal mark or qualifier. */
export function temporalDisplayWording(
  text: string | undefined, coding: FhirCoding | undefined, locale: string,
  concept?: MedicationInstructionConceptDefinition
): { text: string; retained: boolean } | undefined {
  if (!coding?._display || !coding.display || !coding.code || !coding.system) return undefined;
  const selected = concept ?? getMedicationInstructionConcept(coding.code, coding.system);
  if (selected?.role !== AdviceArgumentRole.Time) return undefined;
  const translation = getPrimitiveTranslation(coding._display, locale);
  if (!translation) return undefined;
  const label = text ?? coding.display;
  const body = temporalInstructionLabel(label);
  if (!body || body !== temporalInstructionLabel(coding.display) ||
      isRegisteredTemporalInstructionText(translation, selected) && !isRegisteredTemporalInstructionText(label, selected))
    return { text: label, retained: true };
  return { text: translation, retained: false };
}

/** A registered Time qualifier joins the administration's existing timing
 * phrase. Unknown authored instructions retain their separate source row. */
export function localizedTemporalInstruction(
  instruction: CanonicalAdditionalInstructionExpr, locale: string
): { text: string; placement: "inline" | "independent"; argument?: AdviceArgument } | undefined {
  const coding = instruction.coding;
  if (!coding?.code || !coding.system) return undefined;
  const concept = getMedicationInstructionConcept(coding.code, coding.system);
  if (concept?.role !== AdviceArgumentRole.Time) return undefined;
  const selectedWording = localizedValue(instruction.i18n, locale) ??
    temporalDisplayWording(instruction.text, coding, locale, concept)?.text;
  const suppliedText = instruction.text ?? coding.display;
  // A concept identifies the time head, not every authored qualification.
  // Keep complete supplied wording when exact registered wording does not cover it.
  if (selectedWording && resolveMedicationInstructionConcept(selectedWording) !== concept) {
    // An already governed head is complete wording only when the source has
    // no further qualification; keep its governor without realizing it twice.
    const selectedHead = isRegisteredTemporalInstructionText(selectedWording, concept);
    if (suppliedText && selectedHead && !isRegisteredTemporalInstructionText(suppliedText, concept))
      return { text: suppliedText, placement: "independent" };
    return { text: selectedWording, placement: selectedHead ? "inline" : "independent" };
  }
  if (suppliedText && !isRegisteredTemporalInstructionText(suppliedText, concept))
    return { text: suppliedText, placement: "independent" };
  const argument = argumentFromConceptDefinition(concept, instruction.text ?? concept.display);
  const time = selectedWording ?? localizedValue(argument.i18n, locale);
  const text = time && (isGovernedTemporalInstructionText(time, concept) ? time
    : getInstructionActionLocaleAdapter(locale).directTime?.(time, argument, undefined, locale));
  return text ? { text, placement: "inline", argument } : undefined;
}

/** Recognize a complete native label, without replaying a registered
 * renderer or probing language detectors to join two known words. */
export function matchesNativeNegatedWording(
  input: InstructionActionRealizationInput, wording: string, kind?: AdviceRelation, body?: string
): boolean {
  const native = getNativeInstructionActionLocaleAdapter(baseLanguageTag(input.locale) ?? input.locale.toLowerCase());
  if (!native) return false;
  let guard: string | undefined;
  if (kind !== undefined) {
    const lead = localizeAdviceRelation(kind, input.locale);
    if (!lead || !body) return false;
    guard = native.joinConditionLead(lead, body);
    if (!wording.endsWith(guard)) return false;
  }
  const action = native.renderNegated(native.selectLexicalRealization?.(input) ?? input, undefined);
  return guard === undefined ? wording === action : wording === action + guard || wording === action + " " + guard;
}

/** The selected object can retain its source article while its lexical
 * translation names the bare head. Test only the built-in lexical witness,
 * without invoking a recognition callback again during formatting. */
export function articleSelectsInstructionObject(
  locale: string, text: string, predicate: string, label: string
): boolean {
  const selected = getNativeInstructionActionLocaleAdapter(locale)?.qualifiedObjectNominal?.(text, predicate);
  return !!selected && !selected.productReference && selected.head === label &&
    (selected.determiner === "definite" || selected.determiner === "indefinite");
}

/** A selected cadence and duration remain translatable
 * beside an untranslated noun. Retain the complete Object spelling.
 * A provider that owns the source decision or renderer keeps that decision. */
export function timedRepeatObject(frame: AdviceFrame, locale: string): AdviceArgument | undefined {
  if (frame.predicate.realizer !== "relation-duration" || frame.args.length < 2 || frame.args.length > 3 ||
      !frame.authoredOccurrenceId || frame.modality || frame.polarity === AdvicePolarity.Negate ||
      frame.polaritySource === "shared") return undefined;
  const object = frame.args.find(arg => arg.role === AdviceArgumentRole.Object);
  if (!object?.text || object.quantity || object.relation || object.conceptId || object.coding || object.codings?.length ||
      localizedValue(object.i18n, locale) || object.normalized && object.normalized !== object.text.toLowerCase())
    return undefined;
  // A governor already selected by the Duration does not also
  // introduce the independent cadence, in either source order.
  const relation = frame.relation && !frame.args.some(arg =>
    arg.role === AdviceArgumentRole.Duration && arg.relation === frame.relation) ? frame.relation : undefined;
  let cadence = false, duration = false;
  for (const arg of frame.args) {
    if (arg === object) continue;
    if (!cadence && arg.role === AdviceArgumentRole.Time && translatedCadenceTime(arg, locale, arg.relation ?? relation))
      cadence = true;
    else if (!duration && arg.role === AdviceArgumentRole.Duration && arg.quantity &&
        (isElapsedRepeatReference(arg) || arg.relation === AdviceRelation.For && frame.args.length === 3) &&
        getQuantityDurationUnit(arg.quantity) && (arg.quantity.value !== undefined || arg.quantity.range)) duration = true;
    else return undefined;
  }
  if (hasRegisteredInstructionActionSourcePreference(locale) ||
      hasRegisteredInstructionActionWording(locale, false)) return undefined;
  return object;
}

function lowerInitial(value: string): string {
  return value ? value.charAt(0).toLowerCase() + value.slice(1) : value;
}

/** Only stock action wording belongs to the inherited English casing rules. */
export function hasSelectedActionWording(frame: AdviceFrame, locale: string): boolean {
  const definition = getMedicationInstructionAction(frame.predicate.lemma);
  const selected = localizedValue(frame.predicate.i18n, locale);
  return selected !== undefined
    ? selected !== localizedValue(definition?.i18n, locale)
    : frame.predicate.display !== undefined && frame.predicate.display !== definition?.display;
}

/** A stock predicate with an incorporated object uses its declared bare head
 * beside an actual nominal. Caller-selected wording keeps its complete label. */
export function selectedInstructionActionObjectHead(
  definition: MedicationInstructionActionDefinition | undefined, locale: string, label: string,
  object: AdviceArgument | undefined, language: string
): string | undefined {
  if (!object || !definition || label !== (localizedValue(definition.i18n, locale) ?? definition.display))
    return undefined;
  const heads = language === "th" ? TH_EXPLICIT_OBJECT_HEADS
    : language === "en" ? EN_EXPLICIT_OBJECT_HEADS : undefined;
  return heads?.[definition.code];
}

function stockObjectHead(input: InstructionActionRealizationInput, language: "en" | "th"): string | undefined {
  // The English label already names the patch. Only an explicit
  // selection of that nominal supplies the object of the bare verb.
  if (language === "en" && input.theme && input.selectedObject &&
      input.definition?.code === "apply_patch" && input.label === input.definition.display &&
      !hasSelectedActionWording(input.frame, input.locale)) {
    if (input.selectedObject.conceptId === "patch") return "Apply";
    // A qualified product can supply the same coded nominal head.
    for (const part of input.selectedObject.components ?? []) {
      const coding = part.coding;
      if (part.role === "head" && coding?.code &&
          getMedicationInstructionConcept(coding.code, coding.system)?.code === "patch") return "Apply";
    }
  }
  return input.theme || input.substance
    ? selectedInstructionActionObjectHead(input.definition, input.locale, input.label, input.selectedObject, language)
    : undefined;
}

const EN_EXPLICIT_OBJECT_HEADS: Readonly<Record<string, string>> = { consult: "Consult", "eat-food": "Eat" };
const TH_EXPLICIT_OBJECT_HEADS: Readonly<Record<string, string>> = { consult: "ปรึกษา", "eat-food": "รับประทาน" };

/** The duration renderer can take a direct Container in the same nominal
 * position as a Theme. An oblique Container is never the action's target. */
function durationContainer(input: InstructionActionRealizationInput): string | undefined {
  if (!input.container || input.theme || input.site) return undefined;
  const target = input.frame.args.find(arg => arg.role === AdviceArgumentRole.Container);
  return target && !target.relation ? input.container : undefined;
}

/** A full nominal must refer to the selected unqualified stock anatomy.
 * Custom terms and finer site descriptions retain their own wording. */
export function stockSiteObject(locale: string, arg: AdviceArgument, text: string): string | undefined {
  if (!arg.conceptId || arg.coding?.system !== SNOMED_SYSTEM) return undefined;
  const site = DEFAULT_BODY_SITE_SNOMED[arg.conceptId];
  if (!site?.coding?.code || site.coding.code !== arg.coding.code ||
      localizedValue(site.i18n, locale) !== text) return undefined;
  const native = getNativeInstructionActionLocaleAdapter(baseLanguageTag(locale) ?? locale);
  if (!native) return undefined;
  return native.bodySiteObject?.({
    kind: "nominal", text, canonical: arg.conceptId, coding: arg.coding, article: "definite"
  }) ?? text;
}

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

export function instructionSiteRelation(
  input: InstructionActionRealizationInput, site?: AdviceArgument
): string | undefined {
  // A direct target following the product has no authored preposition.
  // Supply the locale's default link only for the selected application Site.
  const relation = selectedActionSiteRelation(input.frame, site) ??
    (site?.role === AdviceArgumentRole.Site && !site.relation && input.material &&
      instructionActionDefinitionForRealization(input.frame)?.applicationVerb
      ? getUniqueAdviceRelationByGrammarFeature("defaultSiteRelation") : undefined);
  return relation ? localizeAdviceRelation(relation, input.locale) ?? relation : undefined;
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
  // A locative Site modifies the direct Container of an object-duration
  // head. It cannot replace that object or absorb its location.
  if (site && (input.theme || container && !selectedContainer?.relation &&
      input.definition?.realizer === "object-duration"))
    return joinLocalizedTokens(input.locale, [input.theme ?? container, instructionSiteRelation(input), site]);
  // A second, unclassified place qualifies the direct object. It has
  // no registered Site label. Keep its own governor and authored text.
  if (!site && !container && input.theme && input.frame.args.length > 1) {
    const first = input.frame.args[0], place = input.frame.args[1];
    if (!first.relation && (first.role === AdviceArgumentRole.Object || first.role === AdviceArgumentRole.Theme) &&
        place.role === AdviceArgumentRole.Object && relationHasSemanticClass(place.relation, "locative") &&
        !place.coding && !place.codings?.length && !place.quantity && !place.conceptId && !place.i18n && place.text)
      return joinLocalizedTokens(input.locale, [input.theme, instructionSiteRelation(input, place), place.text]);
  }
  const object = site ?? input.theme ?? container;
  const target = site === undefined && input.theme === undefined ? selectedContainer : undefined;
  return object ? joinLocalizedTokens(input.locale, [instructionSiteRelation(input, target), object]) : undefined;
}

function relationForSite(input: InstructionActionRealizationInput): AdviceRelation {
  return input.frame.relation ??
    getUniqueAdviceRelationByGrammarFeature("defaultSiteRelation") ??
    (() => { throw new Error("Missing declarative default site relation"); })();
}

/** A companion fills its own slot, even when it is the first Object. */
function durationObject(c: InstructionActionRealizationInput): string | undefined {
  if (c.site || c.container) return siteRelationObject(c);
  if (!c.selectedObject && c.theme) {
    const object = c.frame.args.find(arg => arg.role === AdviceArgumentRole.Theme) ??
      c.frame.args.find(arg => arg.role === AdviceArgumentRole.Object);
    if (relationHasSemanticClass(object?.relation, "accompaniment")) return;
  }
  // A measured direct complement can fill the nominal slot by itself.
  // The Amount does not need a second, coextensive Object to be visible.
  if (!c.theme && c.amount && c.frame.args.some(arg =>
      arg.role === AdviceArgumentRole.Amount && !arg.relation)) return c.amount;
  return c.theme;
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

/** An ungoverned product after the Amount names what was measured.
 * Its lexical role can be Substance or Material. A separate instrument
 * retains its own governor even when both nouns have the same role. */
function measuredProductArgument(frame: AdviceFrame): AdviceArgument | undefined {
  const amount = frame.args[0], noun = frame.args[1];
  if (amount?.role !== AdviceArgumentRole.Amount || !amount.span || !noun?.span ||
      noun.relation || noun.span.start < amount.span.end) return;
  if (noun.role === AdviceArgumentRole.Object || noun.role === AdviceArgumentRole.Theme ||
      noun.role === AdviceArgumentRole.Substance || noun.role === AdviceArgumentRole.Material) return noun;
}

function measuredProduct(c: InstructionActionRealizationInput) {
  const noun = c.amount && measuredProductArgument(c.frame);
  if (!noun) return;
  const text = noun.role === AdviceArgumentRole.Object && !noun.coding && !noun.i18n && !noun.components
    ? noun.text : c.translateArgumentConcept(noun);
  // The quantity already realizes a bare medication theme. Keep the noun
  // selected on the graph and pronounce any qualifier or provider label.
  const product = noun.role === AdviceArgumentRole.Theme && noun.conceptId === "product" &&
    !noun.quantity && !noun.components?.length && noun.coding?.code
    ? getMedicationInstructionConcept(noun.coding.code, noun.coding.system) : undefined;
  const generic = product?.code === "product" && text === (localizedValue(product.i18n, c.locale) ?? product.display);
  return { text: generic ? undefined : text, context: { ...c, selectedObject: noun,
    material: noun.role === AdviceArgumentRole.Material ? undefined : c.material } };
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
      text = joinLocalizedTokens(c.locale, [content.amount, content.text]);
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
  return localizeAdviceRelation(relation,locale,relationHasSemanticClass(relation,"accompaniment")?"instrument":"complement") ?? relation;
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
    const label = thaiAccompanimentRelation(content.relation, c.locale);
    text += label + (includeMaterials ? thaiAsciiSeparated(content.text) : content.text);
  }
  return text;
}

// An unresolved Result still owns its entire text. A negative head can
// retain that text without supplying an unlicensed formation or time lead.
function opaqueResultText(c: InstructionActionRealizationInput): string | undefined {
  if (!c.result || c.frame.relation || c.frame.args.length !== 1) return undefined;
  const arg = c.frame.args[0];
  return arg.role === AdviceArgumentRole.Result && !arg.relation && !arg.conceptId &&
    !arg.coding && !arg.codings?.length && !arg.components?.length && !arg.quantity
    ? c.result : undefined;
}

/** Preserve both typed participants of a negated relational action. */
function negatedAttachmentArguments(c: InstructionActionRealizationInput): {
  theme?: string; target?: string;
} {
  // The shared action selector accepts Object or Theme as the primary
  // nominal. Its separate typed Site remains the attachment target.
  if (c.theme && c.site) return { theme: c.theme, target: c.site };
  const theme = c.frame.args.find(arg => arg.role === AdviceArgumentRole.Theme);
  const target = theme && c.frame.args.find(arg =>
    arg !== theme && (arg.role === AdviceArgumentRole.Site || arg.role === AdviceArgumentRole.Object)
  );
  return theme && target
    ? { theme: c.translateArgumentConcept(theme), target: c.translateArgumentConcept(target) }
    : { target: c.site ?? c.theme ?? c.substance ?? c.material };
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

/** A registered event can retain its authored qualifiers. A point-time lead
 * belongs to a complete equivalent clock, not to the selected relative offset.
 * Other supplied Time wording remains authoritative. */
function suppliedTimeContext(label: string, locale: string) {
  const tokens = applyLocaleLexicon(scanSurfaceTokens(label).map(token => {
    const classified = classifyLexKind(token.original);
    return { original: token.original, lower: token.lower, index: token.index,
      kind: token.kind === SurfaceTokenKind.Punctuation ? LexKind.Punctuation
        : token.kind === SurfaceTokenKind.Separator ? LexKind.Separator : classified.kind,
      value: classified.value, low: classified.low, high: classified.high,
      sourceStart: token.start, sourceEnd: token.end, surfaceIndices: [token.index], sourceText: token.original };
  }), label, locale);
  let limit = tokens.length;
  while (limit > 0 && (tokens[limit - 1].kind === LexKind.Punctuation ||
      tokens[limit - 1].kind === LexKind.Separator)) limit--;
  // A registered clock suffix can end with punctuation. Preserve its
  // extent for the clock reader, excluding any later sentence delimiter.
  const suffix = tokens[limit - 1]?.clockSuffixLength;
  if (suffix && suffix > 1 && limit + suffix - 1 <= tokens.length) limit += suffix - 1;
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
  const tokens = suppliedTimeContext(source, locale).tokens;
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


/** Match the selected anchor with the existing provider readers, without rendering it. */
function selectedTimeAnchorEnd(
  context: ReturnType<typeof suppliedTimeContext>, source: string, start: number,
  selected: AdviceArgument, locale: string, allowSupplied = true
): number | undefined {
  const { tokens, limit } = context;
  if (start >= limit) return undefined;
  const normalized = selected.normalized ?? selected.text;
  const event = eventTimingExpressionAt(tokens, start);
  if (event?.timing === normalized) return start + event.length;
  if (CLOCK_ARGUMENT.test(normalized)) {
    const clock = parseClockAt(tokens, start, limit) ?? relativeNoonAt(tokens, start, limit);
    if (clock) {
      const actual = clock.value.split(":"), expected = normalized.split(":");
      let matches = true;
      for (let part = 0; part < 3; part++) {
        if (Number(actual[part] ?? 0) !== Number(expected[part] ?? 0)) {
          matches = false;
          break;
        }
      }
      if (matches) return start + clock.tokens.length;
    }
  }
  const retained = source.slice(tokens[start].sourceStart, tokens[limit - 1].sourceEnd).trim();
  const weekday = localizedWeekdayArgument(normalized, locale);
  if (weekday && localizedWeekdayArgument(retained, locale) === weekday) return limit;
  if (!allowSupplied) return undefined;
  const label = (localizedValue(selected.i18n, locale) ??
    (selected.normalized === undefined ? selected.text : undefined))?.trim();
  return label && retained === label ? limit : undefined;
}

/** End of this selected Time's measure, governor and anchor in one wording. */
function selectedTimeEnd(
  context: ReturnType<typeof suppliedTimeContext>, wording: string, start: number,
  selected: AdviceArgument, locale: string, relation = selected.relation
): number | undefined {
  if (selected.quantity) {
    const duration = clinicalDurationAt(context, start, true);
    if (!duration || !suppliedTimeDurationMatches(duration, selected.quantity)) return undefined;
    start = duration.end;
    if (!selected.normalized && !relation && start === context.limit) return start;
  }
  if (relation) {
    if (start >= context.limit ||
        resolveActionRelationSurface(normalizeTokenLower(context.tokens[start])) !== relation) return undefined;
    start++;
  }
  return selectedTimeAnchorEnd(context, wording, start, selected, locale);
}

function suppliedTimeIsMeasure(
  context: ReturnType<typeof suppliedTimeContext>, quantity: AdviceArgument["quantity"]
): boolean {
  if (!quantity) return false;
  const duration = clinicalDurationAt(context, 0, true);
  return duration?.end === context.limit && suppliedTimeDurationMatches(duration, quantity);
}

/** A different numeric cadence cannot replace the selected source qualifier.
 * This compares only complete constituents after the same measured Time. */
function translatedMeasuredCadence(
  selected: AdviceArgument, label: string, locale: string, relation: AdviceRelation
): { covered: boolean; qualifier: string } | undefined {
  const sourceLanguage = inferMedicationLocale(selected.text) ?? locale;
  const source = suppliedTimeContext(selected.text, sourceLanguage);
  const sourceEnd = selectedTimeEnd(source, selected.text, 0, selected, sourceLanguage, relation) ??
    selectedTimeAnchorEnd(source, selected.text, selectedClockStart(source.tokens, relation), selected, sourceLanguage, false);
  if (sourceEnd === undefined || sourceEnd >= source.limit) return undefined;
  const original = suppliedCadenceQualifier(source, sourceEnd);
  if (!original || original === true) return undefined;
  const supplied = suppliedTimeContext(label, locale);
  const suppliedEnd = selectedTimeEnd(supplied, label, 0, selected, locale, relation) ??
    selectedTimeAnchorEnd(supplied, label, selectedClockStart(supplied.tokens, relation), selected, locale, false);
  if (suppliedEnd === undefined) return undefined;
  const translated = suppliedCadenceQualifier(supplied, suppliedEnd);
  return { covered: !!translated && translated !== true && original.frequency === translated.frequency &&
    original.period === translated.period && original.periodMax === translated.periodMax && original.unit === translated.unit,
    qualifier: selected.text.slice(source.tokens[sourceEnd].sourceStart, source.tokens[source.limit - 1].sourceEnd) };
}

/** A matching governor may already belong to the supplied event label. */
function suppliedEventStart(tokens: ReturnType<typeof suppliedTimeContext>["tokens"], relation?: AdviceRelation): number {
  return tokens.length && (relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
    resolveActionRelationSurface(normalizeTokenLower(tokens[0])) === relation ? 1 : 0;
}

export function translatedQuantity(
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
  const labels = quantity.unit ? INSTRUCTION_QUANTITY_UNIT_LABELS.get(quantity.unit) : undefined;
  const localizedLabels = labels ? localizedConfig(labels.locales, locale, "en") : undefined;
  const unit = localizedLabels
    ? (singular ? localizedLabels.one : localizedLabels.other)
    : (quantity.unit ?? "");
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

interface QualifiedTimePoint {
  anchor: string;
  qualifier: string;
}

/** A translation of just the measure or anchor cannot attest to independent
 * wording qualifying the measured anchor. Keep that wording with its Time. */
function selectedTimeQualifier(
  selected: AdviceArgument, locale: string, label = localizedValue(selected.i18n, locale),
  relation = selected.relation
): string | QualifiedTimePoint | undefined {
  if (!selected.quantity || !selected.normalized || !selected.text ||
      relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return undefined;
  if (!label || label === selected.text) return undefined;
  const cadence = translatedMeasuredCadence(selected, label, locale, relation);
  if (cadence) return cadence.covered ? undefined : cadence.qualifier;
  if (label !== selected.normalized && label !== localizedTimeArgument(selected.normalized, locale)) {
    const point = suppliedTimeContext(label, locale);
    if (!point.limit) return undefined;
    if (selectedTimeEnd(point, label, 0, selected, locale, relation) !== point.limit &&
        !suppliedTimeIsMeasure(point, selected.quantity)) {
      if (CLOCK_ARGUMENT.test(selected.normalized)) {
        if (suppliedTimeAnchor(label, selected.normalized, locale, undefined, relation, point) === undefined)
          return undefined;
      } else {
        const start = suppliedEventStart(point.tokens, relation);
        if (selectedTimeAnchorEnd(point, label, start, selected, locale, false) !== point.limit) return undefined;
      }
    }
  }
  const language = inferMedicationLocale(selected.text) ?? locale;
  const source = suppliedTimeContext(selected.text, language);
  const end = source.limit ? selectedTimeEnd(source, selected.text, 0, selected, language, relation) : undefined;
  if (end !== undefined) return end < source.limit
    ? selected.text.slice(source.tokens[end].sourceStart, source.tokens[source.limit - 1].sourceEnd) : undefined;

  // Quantity and governor can be separate fields. Only the selected point
  // with an independently licensed qualifier is still a nominal here.
  const start = suppliedEventStart(source.tokens, relation);
  const point = selectedTimeAnchorEnd(source, selected.text, start, selected, language, false);
  if (point !== undefined && point < source.limit) {
    const anchor = suppliedTimeAnchor(selected.text, selected.normalized, language, selected.quantity, relation, source);
    if (anchor !== undefined) return {
      anchor,
      qualifier: selected.text.slice(source.tokens[point].sourceStart, source.tokens[source.limit - 1].sourceEnd)
    };
  }

  // Event-first offsets may qualify the anchor, the displacement, or both.
  // Require the same registered event, direction and complete measure before
  // retaining the two source portions outside that displacement.
  const relative = eventRelativeTimeAt(source, 0, true);
  if (!relative || relative.timing !== selected.normalized || relative.relation !== relation ||
      !suppliedTimeDurationMatches(relative.duration, selected.quantity)) return undefined;
  const { tokens, limit } = source;
  const anchor = relative.anchorEnd > relative.eventEnd
    ? selected.text.slice(tokens[relative.eventEnd].sourceStart, tokens[relative.anchorEnd - 1].sourceEnd) : "";
  const tail = relative.end < limit
    ? selected.text.slice(tokens[relative.end - 1].sourceEnd, tokens[limit - 1].sourceEnd) : "";
  return (anchor + tail).trim() || undefined;
}

/** Check literal coverage of a qualified point using only the chosen
 * measure, relation and clock. No second locale or lexer dispatch. */
function coveredClockPrefix(
  selected: AdviceArgument, locale: string, relation = selected.relation, label = localizedValue(selected.i18n, locale)
): QualifiedTimePoint | undefined {
  if (!label || !selected.quantity || !selected.normalized || !CLOCK_ARGUMENT.test(selected.normalized) ||
      !getQuantityDurationUnit(selected.quantity) ||
      relation !== AdviceRelation.Before && relation !== AdviceRelation.After) return undefined;
  const measure = translatedQuantity(selected.quantity, locale);
  if (!measure) return undefined;
  const relative = (value: string) => joinLocalizedTokens(locale, [
    measure, localizeAdviceRelation(relation, locale, "temporal") ?? relation, value
  ]);
  const point = selected.normalized;
  const full = relative(point);
  const text = selected.text;
  const offset = text.startsWith(full + " ") ? full.length - point.length : 0;
  const anchor = text.slice(offset);
  if (!anchor.startsWith(point + " ")) return undefined;
  if (label.startsWith(point + " ") && anchor.startsWith(label + " ") ||
      offset && label.startsWith(full + " ") && text.startsWith(label + " "))
    return { anchor, qualifier: anchor.slice(point.length).trim() };
  return undefined;
}

function selectedClockStart(
  tokens: ReturnType<typeof suppliedTimeContext>["tokens"], relation?: AdviceRelation
): number {
  const lead = tokens[0] && normalizeTokenLower(tokens[0]);
  return lead && CLOCK_LEAD_TOKENS.has(lead) ? 1 : suppliedEventStart(tokens, relation);
}

/** A bare clock label cannot represent a restriction on the same point.
 * The action renderer and audit share this decision about the retained text. */
export function qualifiedClockWording(
  selected: AdviceArgument, sourceLocale: string, locale: string
): QualifiedTimePoint | undefined {
  if (selected.role !== AdviceArgumentRole.Time || selected.quantity || selected.authoredPhrase ||
      !selected.text || !selected.normalized || !CLOCK_ARGUMENT.test(selected.normalized) ||
      selected.clockAlternatives?.length || selected.relationAlternatives?.length) return undefined;
  const label = localizedValue(selected.i18n, locale);
  if (!label || label === selected.text) return undefined;
  const supplied = suppliedTimeContext(label, locale);
  const lead = selectedClockStart(supplied.tokens, selected.relation);
  if (selectedTimeAnchorEnd(supplied, label, lead, selected, locale, false) !== supplied.limit) return undefined;
  const source = suppliedTimeContext(selected.text, sourceLocale);
  const start = selectedClockStart(source.tokens, selected.relation);
  const end = selectedTimeAnchorEnd(source, selected.text, start, selected, sourceLocale, false);
  if (end === undefined || end === source.limit) return undefined;
  return { anchor: selected.text.slice(source.tokens[start].sourceStart),
    qualifier: selected.text.slice(source.tokens[end].sourceStart, source.tokens[source.limit - 1].sourceEnd) };
}

/** An unmeasured event label covers the selected head only. Preserve
 * its attached wording verbatim unless its own translation supplies it. */
export function qualifiedConditionTime(
  selected: AdviceArgument, sourceLocale: string, locale: string
): QualifiedTimePoint | undefined {
  if (selected.normalized && CLOCK_ARGUMENT.test(selected.normalized))
    return qualifiedClockWording(selected, sourceLocale, locale);
  if (selected.role !== AdviceArgumentRole.Time || selected.quantity || selected.authoredPhrase ||
      !selected.normalized || !selected.text || selected.relationAlternatives?.length ||
      selected.relation !== AdviceRelation.Before && selected.relation !== AdviceRelation.After) return undefined;
  const head = registeredTimeArgument(selected.normalized, sourceLocale);
  const target = registeredTimeArgument(selected.normalized, locale);
  if (!head || !target || !selected.text.startsWith(head + " ")) return undefined;
  const label = localizedValue(selected.i18n, locale);
  const qualifier = label && label !== target &&
    label.startsWith(target + localeRealizationProfile(locale).tokenSeparator)
    ? label.slice(target.length) : selected.text.slice(head.length);
  return { anchor: target + qualifier,
    qualifier: localeRealizationProfile(locale).tokenSeparator ? qualifier.trim() : qualifier };
}

/** Locate the selected Time suffix so a predicate can realize its own
 * aspect first. An absent match needs the whole Time, a matched suffix
 * can still need a separate qualifier. */
export function conditionTimeSuffix(
  wording: string, selected: AdviceArgument, locale: string, whole = false, sourceLocale = locale
): { start: number; remainder: string } | undefined {
  const context = suppliedTimeContext(wording, locale);
  const { tokens, limit } = context;
  for (let i = 0; i < limit && (!whole || i === 0); i++) {
    const end = selectedTimeEnd(context, wording, i, selected, locale);
    if (end === undefined) continue;
    const point = qualifiedConditionTime(selected, sourceLocale, locale);
    const retained = point ?? selectedTimeQualifier(selected, locale) ?? coveredClockPrefix(selected, locale);
    const qualifier = typeof retained === "string" ? retained : retained?.qualifier;
    if (end === limit) return { start: tokens[i].sourceStart, remainder: qualifier ?? "" };
    if (qualifier && wording.slice(tokens[end].sourceStart, tokens[limit - 1].sourceEnd) === (point ? qualifier.trim() : qualifier))
      return { start: tokens[i].sourceStart, remainder: "" };
  }
  return undefined;
}

type SuppliedCadenceEvidence = { frequency: number; period: number; periodMax?: number; unit: string };

/** A complete cadence qualifies one selected anchor. Numeric evidence can
 * establish equivalent translated scope; true alone only licenses wording. */
function suppliedCadenceQualifier(
  { tokens, limit }: ReturnType<typeof suppliedTimeContext>, start: number
): SuppliedCadenceEvidence | true | undefined {
  if (start >= limit) return undefined;
  const lead = normalizeTokenLower(tokens[start]);
  if (start + 1 === limit) {
    const adverb = FREQUENCY_ADVERB_UNITS_DATA.get(lead);
    if (adverb) return { frequency: 1, period: 1, unit: mapPeriodUnitLabel(adverb)! };
    return weeklyWeekdayFromSurface(lead) ? true : undefined;
  }
  if (!EVERY_INTERVAL_TOKENS_DATA.has(lead)) return undefined;
  const singleUnit = start + 2 === limit && mapIntervalUnit(normalizeTokenLower(tokens[start + 1]));
  if (singleUnit) return { frequency: 1, period: 1, unit: singleUnit };
  if (start + 2 < limit) {
    const duration = clinicalDurationAt({ tokens, limit }, start + 1, true);
    if (duration?.end === limit) return duration.comparator ? true
      : { frequency: 1, period: duration.value, periodMax: duration.maximum, unit: duration.unit };
  }
  const alternate = ALTERNATE_INTERVAL_QUANTITIES.has(normalizeTokenLower(tokens[start + 1]));
  const alternateUnit = alternate && start + 3 === limit && mapIntervalUnit(normalizeTokenLower(tokens[start + 2]));
  if (alternateUnit) return { frequency: 1, period: 2, unit: alternateUnit };
  let cursor = start + (alternate ? 2 : 1);
  while (cursor < limit) {
    if (!hasRegisteredWeekdayForm(normalizeTokenLower(tokens[cursor++]))) return undefined;
    if (cursor === limit) return true;
    const separator = normalizeTokenLower(tokens[cursor]);
    const punctuation = tokens[cursor].kind === LexKind.Separator && LIST_SEPARATORS.has(separator);
    if (punctuation) cursor++;
    if (cursor < limit && coordinationConnectorKind(normalizeTokenLower(tokens[cursor])) !== "unknown") cursor++;
    else if (!punctuation) return undefined;
  }
  return undefined;
}

function suppliedTimeAnchor(
  label: string, normalized: string, locale: string, quantity?: AdviceArgument["quantity"], relation?: AdviceRelation,
  context = suppliedTimeContext(label, locale)
): string | undefined {
  const { tokens, limit } = context;
  if (suppliedTimeIsMeasure(context, quantity))
    return localizedTimeArgument(normalized, locale) ?? (CLOCK_ARGUMENT.test(normalized) ? normalized : undefined);
  // The same selected measure and governor can precede a complete anchor.
  // Strip only that proven prefix; the existing anchor reader owns its
  // remaining qualification and rejects a second displacement.
  if (quantity && relation) {
    const duration = clinicalDurationAt(context, 0, true);
    if (duration && suppliedTimeDurationMatches(duration, quantity) && duration.end + 1 < limit &&
        resolveActionRelationSurface(normalizeTokenLower(tokens[duration.end])) === relation)
      return suppliedTimeAnchor(label.slice(tokens[duration.end + 1].sourceStart), normalized, locale, quantity);
  }
  if (!CLOCK_ARGUMENT.test(normalized)) {
    const start = suppliedEventStart(tokens, relation);
    const event = eventTimingExpressionAt(tokens, start);
    if (!event || event.timing !== normalized) return undefined;
    const end = start + event.length;
    const anchorLabel = start ? label.slice(tokens[start].sourceStart) : label;
    if (end === limit) return anchorLabel;
    if (eventRelativeTimeAt({ tokens, limit }, start, true)?.timing === normalized) return undefined;
    // A nominal's registered locative or accompaniment remains part of its
    // anchor. Other supplied wording can already express the complete Time.
    const qualifierStart = tokens[end]?.lower === "," ? end + 1 : end;
    const qualifier = resolveActionRelationSurface(normalizeTokenLower(tokens[qualifierStart]));
    if (quantity && suppliedCadenceQualifier(context, qualifierStart)) return anchorLabel;
    return qualifierStart + 1 < limit &&
      (relationHasSemanticClass(qualifier, "locative") || relationHasSemanticClass(qualifier, "accompaniment"))
      ? anchorLabel : undefined;
  }
  const lead = tokens[0] && normalizeTokenLower(tokens[0]);
  const start = selectedClockStart(tokens, relation);
  const clock = parseClockAt(tokens, start, limit);
  if (!clock && !start && lead &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
    // Only a registered compact governor matching the selected relation may
    // expose its anchor. The same reader must consume the complete remainder.
    for (const prefix of getRelationSplitPrefixes(locale)) {
      if (lead.length > prefix.length && lead.startsWith(prefix) &&
          resolveActionRelationSurface(prefix) === relation)
        return suppliedTimeAnchor(label.slice(tokens[0].sourceStart + prefix.length), normalized, locale, quantity, relation);
    }
  }
  if (!clock) return undefined;
  const clockEnd = start + clock.tokens.length;
  if (clockEnd !== limit) {
    const qualifierStart = tokens[clockEnd]?.lower === "," ? clockEnd + 1 : clockEnd;
    const qualifier = resolveActionRelationSurface(normalizeTokenLower(tokens[qualifierStart]));
    if (!quantity || !suppliedCadenceQualifier(context, qualifierStart) &&
        (qualifierStart + 1 >= limit ||
          !relationHasSemanticClass(qualifier, "locative") && !relationHasSemanticClass(qualifier, "accompaniment")))
      return undefined;
    // A later displacement retains complete authored Time wording. This reader
    // only distinguishes an already selected clock's independent qualifier.
    for (let index = qualifierStart + 1; index < limit; index++) {
      const surface = normalizeTokenLower(tokens[index]);
      const offset = resolveEventOffsetRelationSurface(surface) ?? resolveActionRelationSurface(surface);
      if (offset === AdviceRelation.Before || offset === AdviceRelation.After) return undefined;
    }
  }
  // Equivalent clock precision does not turn an anchor into complete Time wording.
  const expected = normalized.split(":");
  const same = clock.value === normalized || clock.value === normalized + ":00" ||
    clock.value.split(":").every((part, index) => Number(part) === Number(expected[index] ?? 0));
  if (same) return start ? label.slice(tokens[start].sourceStart) : label;
  // A lower-precision label does not discard nonzero seconds of its selected
  // clock. Distinct complete clock labels keep their existing source authority.
  const actual = clock.value.split(":");
  // The existing clock reader owns precision across its licensed spellings.
  return !clock.secondsSpecified && Number(actual[2] ?? 0) === 0 && expected.length > 2 &&
    Number(actual[0]) === Number(expected[0]) && Number(actual[1]) === Number(expected[1])
    ? normalized + (clockEnd < limit ? label.slice(clock.tokens[clock.tokens.length - 1].sourceEnd) : "")
    : undefined;
}

/** Internal selection metadata; public locale inputs and callbacks stay unchanged. */
type SelectedTimeInput = Pick<InstructionActionRealizationInput,
  "locale" | "time" | "timeRelation" | "timeWasRendered"> & {
  selectedTime?: AdviceArgument;
  frame?: AdviceFrame;
};

/** Realize the explicit OR selected by shared-nominal relation coordination.
 * The action owner supplies the alternatives; wording never chooses a relation. */
export function realizeArgumentRelationAlternatives(
  argument: AdviceArgument, locale: string, nominal: string
): string | undefined {
  const alternatives = argument.relationAlternatives;
  if (!alternatives?.length) return undefined;
  const connector = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N.or, locale) ?? "or";
  let heads = localizeAdviceRelation(alternatives[0], locale, "complement") ?? alternatives[0];
  for (let index = 1; index < alternatives.length; index++)
    heads = joinLocalizedTokens(locale, [heads, connector,
      localizeAdviceRelation(alternatives[index], locale, "complement") ?? alternatives[index]]);
  return joinLocalizedTokens(locale, [heads, nominal]);
}

/** Consume the selected typed Time once; locale adapters own direct wording. */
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

/** Only the established definite and addressee renderings share a reference. */
function referenceHead(value: string, locale: string): string {
  const nominal = getNativeInstructionActionLocaleAdapter(baseLanguageTag(locale) ?? locale)?.qualifiedObjectNominal?.(value, "");
  return (nominal && !nominal.productReference &&
    (nominal.determiner === "definite" || nominal.determiner === "addressee") ? nominal.head : value).toLowerCase();
}

/** Check coverage against the same registered spelling and amount. A
 * provider alias can carry different wording and retains its own rendering. */
function measuredSourceReference(selected: AdviceArgument, language: string) {
  if (selected.role !== AdviceArgumentRole.Time || !selected.quantity || !getQuantityDurationUnit(selected.quantity) ||
      selected.relation !== AdviceRelation.Before && selected.relation !== AdviceRelation.After ||
      selected.authoredPhrase || selected.normalized || selected.conceptId || selected.coding || selected.codings?.length ||
      selected.relationAlternatives?.length || selected.sourceRelationCoding) return undefined;
  const measure = translatedQuantity(selected.quantity, language);
  const lead = localizeAdviceRelation(selected.relation, language, "temporal");
  if (!measure || !lead) return undefined;
  const prefix = joinLocalizedTokens(language, [measure, lead]) + " ";
  if (!selected.text.startsWith(prefix)) return undefined;
  const original = referenceHead(selected.text.slice(prefix.length), language);
  return original ? { original, measure, lead, prefix } : undefined;
}

/** Only the selected Time owns its direction. A registered rendering of
 * the other direction cannot stand in for it. Check the complete measure
 * and reference first, preserving any independently qualified wording. */
function measuredReferenceWithOtherLabel(
  selected: AdviceArgument, language: string, label: string,
  evidence?: { tokens: ReturnType<typeof suppliedTimeContext>["tokens"]; measureEnd: number }
): string | undefined {
  const reference = measuredSourceReference(selected, language);
  if (!reference) return undefined;
  const other = selected.relation === AdviceRelation.After ? AdviceRelation.Before : AdviceRelation.After;
  const marker = localizeAdviceRelation(other, language, "temporal");
  const measured = label.startsWith(reference.measure + " ");
  const start = measured ? reference.measure.length + 1 : 0;
  if (!marker || !label.startsWith(marker + " ", start)) return undefined;
  // Respect the existing provider's label evidence where the caller has it.
  if (evidence) {
    const governor = evidence.tokens[measured ? evidence.measureEnd : 0];
    if (governor?.sourceStart !== start || resolveActionRelationSurface(normalizeTokenLower(governor)) !== other)
      return undefined;
  }
  return reference.original === referenceHead(label.slice(start + marker.length + 1), language)
    ? selected.text : undefined;
}

/** A guard without a target translation can still have one source-language
 * label extending its measured reference. Keep the full label and its
 * original measure together. Never select between competing translations. */
function qualifiedSourceReference(selected: AdviceArgument, language: string): string | undefined {
  if (!selected.quantity || !isAuthoredMeasuredTime(selected) || !selected.i18n ||
      Object.keys(selected.i18n).length !== 1) return undefined;
  const label = localizedValue(selected.i18n, language);
  if (!label) return undefined;
  const reference = measuredSourceReference(selected, language);
  if (!reference) return undefined;
  const { original, measure, lead, prefix } = reference;
  const complete = label.startsWith(prefix);
  const marker = complete ? prefix : lead + " ";
  if (!label.startsWith(marker)) return undefined;
  const retained = referenceHead(label.slice(marker.length), language);
  if (!retained.startsWith(original + " ")) return undefined;
  const suffix = retained.slice(original.length + 1);
  const boundary = suffix.indexOf(" ");
  if (boundary < 1 || boundary === suffix.length - 1) return undefined;
  const qualifier = resolveActionRelationSurface(suffix.slice(0, boundary));
  if (relationHasGrammarFeature(qualifier, "conditionalTail") ||
      relationHasSemanticClass(qualifier, "accompaniment") || relationHasSemanticClass(qualifier, "locative"))
    return complete ? label : joinLocalizedTokens(language, [measure, label]);
  return undefined;
}

/** A duration alone covers only the measure. An independent event must
 * survive unless the supplied wording covers the complete Time. */
function completeAuthoredTime(
  selected: AdviceArgument, requested: string | undefined, locale: string
): string | undefined {
  const language = requested ? inferMedicationLocale(requested) ?? locale : locale;
  const label = requested && suppliedTimeContext(requested, language);
  if (requested && label && !suppliedTimeIsMeasure(label, selected.quantity)) {
    // Without a normalized anchor the selected wording is authoritative,
    // except when it is just the governed tail of this exact measured Time.
    if (selected.quantity && isAuthoredMeasuredTime(selected) && selected.text !== requested) {
      const sourceLanguage = inferMedicationLocale(selected.text) ?? locale;
      const source = suppliedTimeContext(selected.text, sourceLanguage);
      const duration = clinicalDurationAt(source, 0, true);
      if (!duration || duration.end + 1 >= source.limit || !suppliedTimeDurationMatches(duration, selected.quantity) ||
          resolveActionRelationSurface(normalizeTokenLower(source.tokens[duration.end])) !== selected.relation) return requested;
      // A translation naming just the same reference cannot displace the
      // duration and governor selected on the complete source Time.
      const anchor = selected.text.slice(source.tokens[duration.end + 1].sourceStart, source.tokens[source.limit - 1].sourceEnd);
      if (referenceHead(anchor, sourceLanguage) === referenceHead(requested.trim(), language)) return selected.text;
      if (label.limit <= 1) return requested;
      if (language === sourceLanguage) {
        const reference = measuredReferenceWithOtherLabel(selected, language, requested,
          { tokens: label.tokens, measureEnd: duration.end });
        if (reference) return reference;
      }
      if (suppliedEventStart(label.tokens, selected.relation) === 1) {
        // The definite article and the addressee's determiner can govern
        // the same complete nominal. An independent tail stays significant.
        const original = selected.text.slice(source.tokens[duration.end + 1].sourceStart, source.tokens[source.limit - 1].sourceEnd);
        const supplied = requested.slice(label.tokens[1].sourceStart, label.tokens[label.limit - 1].sourceEnd);
        const nominal = referenceHead(original, locale), translated = referenceHead(supplied, locale);
        if (nominal === translated) return selected.text;
        // A translation need not repeat the source noun. Within one language
        // require the very same nominal before retaining an independent tail.
        const translatedLead = baseLanguageTag(language) !== baseLanguageTag(sourceLanguage) &&
          label.tokens[0].lower !== source.tokens[duration.end].lower;
        if (translatedLead || translated.startsWith(nominal + " ")) {
          for (let i = 1; i < label.limit; i++) {
            const token = normalizeTokenLower(label.tokens[i]);
            const offset = resolveEventOffsetRelationSurface(token) ?? resolveActionRelationSurface(token);
            if (offset === AdviceRelation.Before || offset === AdviceRelation.After ||
                clinicalDurationAt(label, i, true)) return requested;
          }
          return joinLocalizedTokens(locale, [translatedQuantity(selected.quantity, locale), requested]);
        }
      }
    }
    return requested;
  }
  const sourceLanguage = inferMedicationLocale(selected.text) ?? locale;
  const source = suppliedTimeContext(selected.text, sourceLanguage);
  if (suppliedTimeIsMeasure(source, selected.quantity)) return undefined;
  return (!requested && qualifiedSourceReference(selected, sourceLanguage)) || selected.text;
}

/** An unnormalized Before still carries a complete reference when its
 * typed measure and governor already introduce a longer authored argument. */
function measuredReferenceBefore(
  selected: AdviceArgument, locale: string, time: string, requested = localizedValue(selected.i18n, locale)
): string | undefined {
  if (selected.role !== AdviceArgumentRole.Time || selected.normalized || selected.conceptId ||
      !selected.quantity || !getQuantityDurationUnit(selected.quantity) || selected.authoredPhrase ||
      selected.relation !== AdviceRelation.Before || !time) return undefined;
  if (!requested) {
    // A guard can retain a single source-language label when the target
    // lacks one. Never select among several independent translations.
    const keys = Object.keys(selected.i18n ?? {});
    if (keys.length !== 1) return undefined;
    const label = localizedValue(selected.i18n, keys[0]);
    return label ? measuredReferenceBefore(selected, keys[0], translatedQuantity(selected.quantity, keys[0]), label) : undefined;
  }
  const marker = localizeAdviceRelation(selected.relation, locale, "temporal") ?? selected.relation;
  const prefix = joinLocalizedTokens(locale, [time, marker]) + " ";
  if (!selected.text.startsWith(prefix)) return undefined;
  const complete = requested.startsWith(prefix);
  const lead = complete ? prefix : marker + " ";
  if (!requested.startsWith(lead)) return measuredReferenceWithOtherLabel(selected, locale, requested);
  const reference = requested.slice(lead.length);
  if (!reference) return undefined;
  if (selected.text !== prefix + reference) {
    // Require complete agreement with an existing nominal realization. An
    // ordinal change or unrelated event must never be treated as coverage.
    const adapter = getNativeInstructionActionLocaleAdapter(baseLanguageTag(locale) ?? locale);
    const noun = adapter?.qualifiedObjectNominal?.(reference, "");
    if (!noun || noun.productReference ||
        noun.determiner !== "addressee" && noun.determiner !== "definite") return undefined;
    const definite = adapter?.realizeObjectDeterminer?.(noun.head, "definite");
    if (!definite) return undefined;
    if (selected.text !== prefix + definite && !getMedicationInstructionConcept("medication-administration")?.aliases?.some(
        alias => selected.text === prefix + joinLocalizedTokens(locale, [alias, definite]))) return undefined;
  }
  return complete ? requested : selected.text;
}

/** Share retained wording between realization and translation audit. */
export function retainedTimeArgumentWording(
  selected: AdviceArgument, locale: string, time: string, relation = selected.relation,
  requested = localizedValue(selected.i18n, locale)
): string | undefined {
  const retained = retainedTimeWording(selected, locale, time, relation, requested);
  return coveredClockPrefix(selected, locale, relation, requested)?.anchor ??
    (typeof retained === "string" ? retained : retained?.anchor);
}

function retainedTimeWording(
  selected: AdviceArgument, locale: string, time: string, relation: AdviceRelation | undefined, requested: string | undefined
): string | QualifiedTimePoint | undefined {
  if (relation === AdviceRelation.Before && !selected.normalized)
    return measuredReferenceBefore(selected, locale, time, requested);
  if (isAuthoredMeasuredTime(selected)) {
    const chosen = completeAuthoredTime(selected, requested, locale);
    return chosen !== requested ? chosen : undefined;
  }
  if (!selected.quantity || !selected.normalized ||
      (relation !== AdviceRelation.Before && relation !== AdviceRelation.After) ||
      !getQuantityDurationUnit(selected.quantity) ||
      !localizedTimeArgument(selected.normalized, locale) && !CLOCK_ARGUMENT.test(selected.normalized)) return undefined;
  if (requested !== undefined) {
    const retained = selectedTimeQualifier(selected, locale, requested, relation);
    return typeof retained === "string" ? selected.text : retained;
  }
  const sourceLocale = inferMedicationLocale(selected.text) ?? locale;
  const label = localizedValue(selected.i18n, sourceLocale);
  // The frame can govern this Time even when the argument has no marker.
  if (label) {
    const retained = selectedTimeQualifier(selected, sourceLocale, label, relation);
    if (retained) return typeof retained === "string" ? selected.text : retained;
  }
  const source = label || selected.text;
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
  if (duration && suppliedTimeDurationMatches(duration, selected.quantity) &&
      resolveActionRelationSurface(normalizeTokenLower(context.tokens[duration.end])) === relation) {
    const target = eventTimingExpressionAt(context.tokens, duration.end + 1);
    if (target?.timing === selected.normalized && duration.end + 1 + target.length === context.limit)
      return undefined;
    if (CLOCK_ARGUMENT.test(selected.normalized) && duration.end + 1 < context.limit &&
        suppliedTimeAnchor(source.slice(context.tokens[duration.end + 1].sourceStart),
          selected.normalized, sourceLocale) !== undefined) return undefined;
  }
  const relative = eventRelativeTimeAt(context, 0);
  if (relative?.timing === selected.normalized && relative.relation === relation &&
      relative.anchorEnd === relative.eventEnd && suppliedTimeDurationMatches(relative.duration, selected.quantity))
    return undefined;
  return source;
}

/** A heading or a partial list cannot stand for the selected limits.
 * Compare the supplied wording against every bound in order, retaining
 * any trailing qualifications when the full expression is present. */
export function typedClockWordingCovered(
  options: NonNullable<AdviceArgument["clockAlternatives"]>, label: string, locale: string,
  wholeLabel = false
): boolean {
  if (!label?.trim() || !options.length || !options.every(completeClockWindowWording)) return false;
  if (clockChoicesCoverWording(options, label)) return true;
  const context = suppliedTimeContext(label, locale);
  let cursor = 0, previous: typeof options[number] | undefined;
  const matches = (bound: typeof options[number], connector: "conjunction" | "disjunction") => {
    if (cursor) {
      if (context.tokens[cursor]?.original === ",") cursor++;
      if (cursor >= context.limit ||
          coordinationConnectorKind(normalizeTokenLower(context.tokens[cursor])) !== connector) return false;
      cursor++;
    }
    // A duration range has no scalar Advice quantity. It remains part of
    // the full label, and cannot stand for a separately supplied offset.
    const lead = !bound.quantity && clinicalDurationAt(context, cursor, true);
    if (lead && lead.range) cursor = lead.end;
    const relation = previous && !previous.quantity && !bound.quantity &&
      previous.relation === bound.relation && parseClockAt(context.tokens, cursor, context.limit)
      ? undefined : bound.relation;
    const end = selectedTimeEnd(context, label, cursor, {
      role: AdviceArgumentRole.Time, text: "", normalized: bound.time, relation, quantity: bound.quantity
    }, locale);
    if (end === undefined) return false;
    previous = bound;
    cursor = end;
    return true;
  };
  return options.every(option => matches(option, "disjunction") &&
    (!option.and || option.and.every(bound => matches(bound, "conjunction")))) && (!wholeLabel || cursor === context.limit);
}

function clockChoiceWording(arg: AdviceArgument, locale: string, review?: CourseLanguage): string {
  const supplied = localizedValue(arg.i18n, locale);
  const options = arg.clockAlternatives ?? [];
  const label = supplied ?? arg.text;
  const limits = clockChoiceWords(options, locale, review, arg.sourceExtensions);
  if (!label?.trim()) return limits;
  const language = inferMedicationLocale(label) ?? locale;
  if (clockChoicesCoverWording(options, temporalInstructionLabel(label)))
    return review || !supplied && baseLanguageTag(locale) !== language ? limits : label;
  if (!review && typedClockWordingCovered(options, label, language, true)) return label;
  // A partial label or an additional qualification does not replace
  // the typed alternatives. Keep the two distinct in the display.
  return label + " (" + limits + ")";
}

/** A label containing independent qualifications does not become redundant
 * because the typed limits agree. Compare complete registered realizations,
 * without parsing a supplied narrative into a second set of clinical limits. */
export function clockChoicesCoverWording(
  options: NonNullable<AdviceArgument["clockAlternatives"]>, label: string | undefined
): boolean {
  // Adjacent clock and relation labels may be joined or separated by
  // whitespace. Keep every lexical, numeric and punctuation character.
  const compact = (value: string) => value.replace(/\s+/gu, "").toLowerCase();
  const text = label && compact(label);
  if (!text || !label) return true;
  const complete = (value: string) => {
    for (const language of nativeInstructionActionLocales()) {
      if (compact(clockChoiceWords(options, language)) === value) return true;
    }
    return false;
  };
  if (complete(text)) return true;
  // Normalize only the registered noon operand of a complete relative
  // choice. The full wording must still match, including every offset.
  if (options.length > 1 && options.some(option => option.time === "12:00:00" || option.time === "12:00")) {
    const { tokens, limit } = suppliedTimeContext(label, inferMedicationLocale(label) ?? "en");
    for (let i = 0; i < limit; i++) {
      const noon = relativeNoonAt(tokens, i, limit);
      if (noon) return complete(compact(label.slice(0, tokens[i].sourceStart) + noon.value.slice(0, 5) +
        label.slice(tokens[i].sourceEnd)));
    }
  }
  return false;
}

function clockChoiceWords(
  options: NonNullable<AdviceArgument["clockAlternatives"]>, locale: string, review?: CourseLanguage,
  retained?: AdviceArgument["sourceExtensions"]
): string {
  const and = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N.and, locale) ?? "and";
  const or = localizedValue(ACTION_COORDINATION_CONNECTOR_I18N.or, locale) ?? "or";
  const words: string[] = [];
  const addBound = (bound: NonNullable<AdviceArgument["clockAlternatives"]>[number]) => {
    const time = bound.time.length === 8 && bound.time.endsWith(":00") ? bound.time.slice(0, 5) : bound.time;
    if (bound.quantity) words.push(translatedQuantity(bound.quantity, locale) || review?.unspecified || "");
    words.push(localizeAdviceRelation(bound.relation, locale, "temporal") ?? bound.relation, time);
  };
  for (const option of options) {
    if (words.length) words.push(or);
    const start = words.length;
    addBound(option);
    if (option.and) for (const limit of option.and) {
      words.push(and);
      addBound(limit);
    }
    if (review && !completeClockWindowWording(option))
      words.push(review.reviewTiming(joinLocalizedTokens(locale, words.splice(start))));
  }
  if (review && retained) for (const field of retained) {
    if (!retainedClockOption(field)) continue;
    if (words.length) words.push(or);
    const relation = field.url === "beforeClockOption" ? AdviceRelation.Before :
      field.url === "afterClockOption" ? AdviceRelation.After : undefined;
    const bound = relation && localizeAdviceRelation(relation, locale, "temporal");
    words.push(review.reviewTiming(joinLocalizedTokens(locale, [bound, review.unspecified])));
  }
  return joinLocalizedTokens(locale, words);
}

/** A retained temporal phrase keeps its source word boundary when
 * the target language normally joins adjacent tokens. The same
 * rule applies to a primary Time and to subsequent adjuncts. */
export function retainedTimeNeedsSpace(arg: AdviceArgument | undefined, phrase: string | undefined): boolean {
  return !!phrase && arg?.role === AdviceArgumentRole.Time && !!arg.authoredPhrase &&
    !arg.normalized && arg.text === phrase && !!localeRealizationProfile(inferMedicationLocale(phrase)).tokenSeparator;
}

export function realizeTimeArgument(c: SelectedTimeInput, review?: CourseLanguage): string | undefined {
  const civil=c.selectedTime,relationOfDay=civil?.relation;
  if(civil?.role===AdviceArgumentRole.Time&&civil.normalized&&/^\d{4}-\d{2}-\d{2}$/.test(civil.normalized)&&
      (relationOfDay===AdviceRelation.Before||relationOfDay===AdviceRelation.After||relationOfDay===AdviceRelation.On||relationOfDay===AdviceRelation.Until)){
    const adapter=getInstructionActionLocaleAdapter(c.locale);
    const governor=relationOfDay===AdviceRelation.On?adapter.civilDayIntroducer:
      (relationOfDay===AdviceRelation.Until?adapter.untilPoint?.event:undefined)??localizeAdviceRelation(relationOfDay,c.locale,"temporal");
    if(governor){
      if(c.timeWasRendered!==undefined)c.timeWasRendered=true;
      return governor+" "+civil.normalized;
    }
  }
  if (c.selectedTime?.occurrenceCap) {
    const wording=(review ?? resolveCourseLanguage(c.locale)).occurrenceCap?.(c.selectedTime.occurrenceCap);
    if (wording) { if (c.timeWasRendered !== undefined) c.timeWasRendered=true; return wording; }
  }
  if (c.selectedTime && (c.selectedTime.clockAlternatives?.length || hasRetainedClockOptions(c.selectedTime))) {
    if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
    // The graph already localized the incomplete branch for this action.
    if (c.time && (hasRetainedClockOptions(c.selectedTime) ||
        !c.selectedTime.clockAlternatives?.every(completeClockWindowWording))) return c.time;
    return clockChoiceWording(c.selectedTime, c.locale, review);
  }
  if (c.selectedTime && isAuthoredMeasuredTime(c.selectedTime)) {
    const wording = completeAuthoredTime(c.selectedTime, localizedValue(c.selectedTime.i18n, c.locale), c.locale);
    if (wording) {
      if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
      return wording;
    }
  } else if (c.selectedTime?.authoredPhrase) {
    if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
    // A supplied translation of the complete phrase includes its governor.
    return c.selectedTime.normalized
      ? localizedValue(c.selectedTime.i18n, c.locale) ?? c.selectedTime.text : c.selectedTime.text;
  }
  if (!c.time) return undefined;
  const relation = c.timeRelation;
  const selected = c.selectedTime;
  if (selected?.role === AdviceArgumentRole.Time && !selected.quantity && !selected.normalized &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
    const wording = localizedValue(selected.i18n, c.locale) ?? selected.text;
    const context = suppliedTimeContext(wording, inferMedicationLocale(wording) ?? c.locale);
    const duration = clinicalDurationAt(context, 0, true);
    if (duration && resolveActionRelationSurface(normalizeTokenLower(context.tokens[duration.end])) === relation) {
      const anchorStart = duration.end + 1;
      const event = eventTimingExpressionAt(context.tokens, anchorStart);
      const clock = event ? undefined : parseClockAt(context.tokens, anchorStart);
      if ((event || clock) && anchorStart + (event?.length ?? clock!.tokens.length) === context.limit) {
        if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
        return wording;
      }
    }
  }
  if (selected?.quantity && selected.normalized &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After) &&
      getQuantityDurationUnit(selected.quantity)) {
    const anchor = localizedTimeArgument(selected.normalized, c.locale) ??
      (CLOCK_ARGUMENT.test(selected.normalized) ? selected.normalized : undefined);
    const requested = localizedValue(selected.i18n, c.locale);
    if (!anchor && requested && selected.text && requested !== selected.text &&
        completeAuthoredTime(selected, requested, c.locale) === selected.text) {
      // There is no separate stock label for this anchor. A translated
      // measure alone cannot displace the complete authored Time.
      if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
      return selected.text;
    }
    if (anchor) {
      const retained = retainedTimeWording(selected, c.locale, c.time, relation, requested);
      if (requested !== undefined && typeof retained === "string") {
        if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
        return retained;
      }
      const point = typeof retained === "string" ? undefined : retained?.anchor;
      const supplied = requested ?? (typeof retained === "string" ? retained : undefined);
      const suppliedLocale = typeof retained === "string" ? inferMedicationLocale(selected.text) ?? c.locale : c.locale;
      const suppliedAnchor = supplied === anchor ? supplied
        : supplied ? suppliedTimeAnchor(supplied, selected.normalized, suppliedLocale, selected.quantity, relation) : undefined;
      const rendered = supplied && supplied !== anchor && suppliedAnchor === undefined
        ? supplied : supplied !== undefined && requested === undefined ? undefined
          : getInstructionActionLocaleAdapter(c.locale).directTime?.(c.time, selected, relation, c.locale);
      const relative = (event: string) => joinLocalizedTokens(c.locale, [
        c.time, localizeAdviceRelation(relation, c.locale, "temporal") ?? relation, event
      ]);
      // The exact bare offset covers the point but omits its qualifier.
      // Keep independent provider wording and never call the provider twice.
      const bare = suppliedAnchor ?? supplied ?? anchor;
      const covered = !point && supplied && coveredClockPrefix(selected, suppliedLocale, relation, supplied);
      const qualified = point ?? (covered ? covered.anchor : undefined);
      const complete = covered && suppliedAnchor === undefined && rendered === supplied
        ? selected.text : qualified !== undefined && (rendered === undefined || rendered === relative(bare))
          ? relative(qualified) : rendered ?? relative(bare);
      // A caller replacement can be independent of the scheduled event.
      // Claim its display only when the complete selected Time was used.
      // A prohibition already consumed its own Time, including an override.
      if (c.timeWasRendered !== undefined && (c.frame?.polarity === AdvicePolarity.Negate ||
          rendered === undefined || complete !== rendered || rendered === relative(bare))) c.timeWasRendered = true;
      return complete;
    }
  }
  // A stock point names a time, whereas a complete translated predicate
  // or supplied phrase retains the wording selected by its own provider.
  if (relation === AdviceRelation.Until && selected?.role === AdviceArgumentRole.Time &&
      selected.normalized && !selected.quantity && !localizedValue(selected.i18n, c.locale)) {
    const point = getInstructionActionLocaleAdapter(c.locale).untilPoint;
    const prefix = point && (CLOCK_ARGUMENT.test(selected.normalized) ? point.clock
      : localizedTimeArgument(selected.normalized, c.locale) ? point.event : undefined);
    if (prefix) {
      if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
      return joinLocalizedTokens(c.locale, [prefix, c.time]);
    }
  }
  if (selected && relation === AdviceRelation.Before) {
    const reference = measuredReferenceBefore(selected, c.locale, c.time);
    if (reference) {
      if (c.timeWasRendered !== undefined) c.timeWasRendered = true;
      return reference;
    }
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

/** The same typed complements feed either locale's word order. */
function relationDurationContent(c: InstructionActionRealizationInput, wording: Pick<typeof ENGLISH_COURSE, "relativeEvent">) {
  // An ungoverned activity can be the object of Repeat while a separate
  // Duration supplies the elapsed interval. Keep both selected arguments.
  const task = c.duration && c.activity && c.frame.predicate.semanticClass === "repeat" &&
    c.frame.args.some(argument => argument.role === AdviceArgumentRole.Activity && !argument.relation)
    ? c.activity : undefined;
  const object = c.theme ? joinLocalizedTokens(c.locale, [c.amount, c.theme]) : c.amount ?? c.site ?? task;
  const target = c.duration ?? c.activity;
  const complement = c.frame.args.find(argument => argument.role ===
    (c.duration ? AdviceArgumentRole.Duration : AdviceArgumentRole.Activity));
  const targetRelation = complement?.relation ?? c.frame.relation;
  // A qualified period contains its own governor and ordinal.
  // Rendering its length alone loses the treatment position.
  if (c.duration && complement?.authoredPhrase)
    return { object, target: complement.text, relation: undefined, objectRelation: undefined,
      time: realizeTimeArgument(c), course: true };
  // A Duration and its Activity share a directional governor. Realize
  // the complete offset with the same locale rule as a relative Time.
  if (c.duration && c.activity && complement?.quantity && c.selectedActivity?.relation === complement.relation &&
      (complement.relation === AdviceRelation.Before || complement.relation === AdviceRelation.After)) {
    return { object, target: wording.relativeEvent(c.duration, c.activity, complement.relation === AdviceRelation.Before),
      relation: undefined, objectRelation: undefined, time: realizeTimeArgument(c), course: false };
  }
  const relation = target && (c.duration
    ? relationHasGrammarFeature(targetRelation, "durationComplement") || relationHasGrammarFeature(targetRelation, "durationLead") ||
      complement?.relation === AdviceRelation.In && complement.quantity
    : relationHasGrammarFeature(targetRelation, "activityFallback"))
    ? localizeAdviceRelation(targetRelation, c.locale, c.duration ? "duration" : undefined) ?? targetRelation : undefined;
  // A separately selected procedural cadence does not govern the Site.
  const site = c.site && c.frame.predicate.semanticClass === "repeat" &&
    c.frame.args.some(arg => arg.role === AdviceArgumentRole.Site && arg.relation === c.frame.relation);
  const objectRelation = !c.amount && !target && (!c.time || site) && object &&
    relationHasSemanticClass(c.frame.relation, "locative")
    ? localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation : undefined;
  // A course bounds the cadence. Keep the recurrence beside its
  // verb before expressing that bound, independently of an After/In delay.
  const course = c.frame.predicate.semanticClass === "repeat" && complement?.relation === AdviceRelation.For &&
    !!c.duration && !!c.time;
  return { object, target, relation, objectRelation, time: realizeTimeArgument(c), course };
}

function renderEnglishRelationDuration(c: InstructionActionRealizationInput): string {
  const { object, target, relation, objectRelation, time, course } = relationDurationContent(c, ENGLISH_COURSE);
  const duration = target ? ` ${relation ? relation + " " : ""}${target}` : "";
  const cadence = time ? " " + time : "";
  return `${c.label}${object ? ` ${objectRelation ? objectRelation + " " : ""}${object}` : ""}${renderEnglishAccompaniment(c)}` +
    `${c.manner ? ` ${c.manner}` : ""}` +
    (course ? cadence + duration : duration + cadence);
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
function mixArgumentContent(c: InstructionActionRealizationInput & { presentation?: "adjunct" | "dose" }) {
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
  // A selected Time may supply the frame relation. It cannot turn
  // a direct medication Amount into a mixing vehicle.
  const vehicleRelation = substanceArg?.relation ??
    (additionalCompanions?.some(arg => arg.relation === c.frame.relation) ||
      !substanceArg && c.time && c.timeRelation === c.frame.relation ? undefined : c.frame.relation);
  const vehicleAmount = amountArg?.conceptId && amountArg.relation &&
    (relationHasSemanticClass(amountArg.relation, "accompaniment") ||
      relationHasSemanticClass(amountArg.relation, "locative"));
  const hasSeparateVehicle = substanceArg && vehicleRelation &&
    (relationHasGrammarFeature(vehicleRelation, "accompanimentComplement") ||
      relationHasSemanticClass(vehicleRelation, "accompaniment") ||
      relationHasSemanticClass(vehicleRelation, "locative"));
  // A dose-defining action can take its Amount directly. Without a
  // vehicle or a governing relation, that amount is not an instrument.
  const doseAmount = themeArg || hasSeparateVehicle ||
    (!substanceArg && !vehicleRelation && amountArg?.quantity && !amountArg.relation &&
      (c.definition?.definesDose || c.presentation === "dose"));
  const primaryAmount = !vehicleAmount && doseAmount && !amountAlreadyInTheme ? c.amount : undefined;
  const substanceAmount = substanceArg?.quantity ? substanceQuantity
    : vehicleAmount ? c.amount : doseAmount || amountAlreadyInTheme ? undefined : c.amount;
  return { theme, themeAmount, substance, substanceArg, amountArg, additionalCompanions, vehicleRelation,
    coextensiveAmount, primaryAmount, substanceAmount };
}

/** Existing stock concept and clock meanings supplement each stock adapter's wording. */
function stockTimeArgumentHasMeaning(time: string, selected: AdviceArgument | undefined, locale: string): boolean {
  const value = selected?.normalized ?? time;
  return Boolean(selected?.conceptId) || CLOCK_ARGUMENT.test(value) ||
    Boolean(localizedTimeArgument(value, locale)) || Boolean(localizedWeekdayArgument(value, locale)) ||
    !selected && resolveMedicationInstructionConcept(value)?.role === AdviceArgumentRole.Time;
}

/** Both the indicator and the stock renderer need the same lexical
 * proof. A timing identifier does not translate an added qualifier. */
function completeCadenceWording(selected: AdviceArgument, code: string): boolean {
  const cadence = TIMING_ABBREVIATIONS[code.toLowerCase()];
  const text = selected.text.trim().toLowerCase();
  const word = WORD_FREQUENCIES[text];
  return !text || TIMING_ABBREVIATIONS[text]?.code === cadence.code ||
    !!word && word.frequency === cadence.frequency && cadence.period === 1 && word.periodUnit === cadence.periodUnit ||
    matchesCadenceArgument(code.toUpperCase(), text);
}

function cadenceCode(selected: AdviceArgument | undefined, relation?: AdviceRelation): string | undefined {
  const code = selected?.coding?.code;
  if (!code || relation || selected.authoredPhrase || selected.quantity ||
      selected.normalized && selected.normalized !== code) return undefined;
  return code;
}

export function translatedCadenceTime(selected: AdviceArgument, locale: string, relation?: AdviceRelation): boolean {
  const code = cadenceCode(selected, relation);
  if (!code || !isStandardTimingCoding(selected.coding)) return false;
  const cadence = TIMING_ABBREVIATIONS[code.toLowerCase()];
  return !!(cadence?.period && cadence.periodUnit && !cadence.when?.length &&
    registeredCadenceArgument(code, locale) && completeCadenceWording(selected, code));
}

/** A selected complete standard cadence is an adverb, not a point-time anchor. */
function directCadenceTime(
  time: string, selected: AdviceArgument | undefined, relation: AdviceRelation | undefined, locale: string
): string | undefined {
  if (!relation && !selected?.authoredPhrase && selected?.quantity && selected.normalized?.startsWith("frequency/")) {
    const pattern = localizedValue(selected.i18n, locale) ?? localizedTimeArgument(selected.normalized, locale);
    return pattern ? pattern.replace("{count}", time) : selected.text;
  }
  if (!relation && !selected?.authoredPhrase &&
      (selected?.normalized === "recurrence-interval" || selected?.normalized === "dose-denominator") &&
      selected.quantity && getQuantityDurationUnit(selected.quantity)) {
    const prefix = localizedValue(selected.i18n, locale) ?? localizedTimeArgument(selected.normalized, locale);
    return prefix ? prefix + localeRealizationProfile(locale).quantitySeparator + time : selected.text;
  }
  const code = cadenceCode(selected, relation);
  if (!selected || !code) return undefined;
  if (!isStandardTimingCoding(selected.coding)) {
    // An identifier from another namespace is not itself the supplied
    // wording, even when the normalized slot repeats that identifier.
    return !hasStandardTimingSystem(selected.coding) && selected.normalized === code && selected.text.trim()
      ? localizedValue(selected.i18n, locale) ?? selected.text : undefined;
  }
  const cadence = TIMING_ABBREVIATIONS[code.toLowerCase()];
  if (!cadence?.period || !cadence.periodUnit || cadence.when?.length) return undefined;
  const supplied = localizedValue(selected.i18n, locale);
  if (supplied) return supplied;
  if (!completeCadenceWording(selected, code)) return selected.text;
  return localizedCadenceArgument(code, locale) ?? time;
}

function englishDirectTime(time: string, selected?: AdviceArgument, relation?: AdviceRelation, locale = "en"): string | undefined {
  const cadence = directCadenceTime(time, selected, relation, locale);
  if (cadence !== undefined) return cadence;
  if (selected?.quantity && selected.normalized &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
    const supplied = localizedValue(selected.i18n, locale);
    const anchor = (supplied && supplied !== selected.normalized
      ? suppliedTimeAnchor(supplied, selected.normalized, locale, selected.quantity, relation) : undefined) ??
      supplied ?? localizedTimeArgument(selected.normalized, locale) ??
      (CLOCK_ARGUMENT.test(selected.normalized) ? selected.normalized : undefined);
    if (anchor) return ENGLISH_COURSE.relativeEvent(time, anchor, relation === AdviceRelation.Before);
  }
  if (selected?.conceptId === "usual-regimen-time") return "at the usual time";
  if (selected?.conceptId === "remembered-dose-time" && !relation) return time;
  if (!relation && selected?.conceptId === "after-first-administration" && (selected.quantity?.value !== undefined || selected.quantity?.range)) {
    const anchor = localizedValue(selected.i18n, locale);
    return anchor ? time + " " + anchor : selected.text || time;
  }
  const authoredWeekday = selected && (relation === undefined || relation === AdviceRelation.On) && localizedValue(selected.i18n, locale) === undefined
    ? localizedWeekdayArgument(selected.text, "en") : undefined;
  if (authoredWeekday && isRecurringWeekdayForm(selected!.text.trim().toLowerCase()))
    return joinLocalizedTokens("en", [localizeAdviceRelation(AdviceRelation.On, "en", "temporal"), authoredWeekday + "s"]);
  const weekday = localizedWeekdayArgument(time, "en");
  if (weekday) return joinLocalizedTokens("en", [
    localizeAdviceRelation(AdviceRelation.On, "en", "temporal"), weekday
  ]);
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

/** The existing duration-activity target selects its own relation. A leading
 * Duration governor cannot replace a later Activity or Object governor. */
function durationActivityTargetRelation(c: InstructionActionRealizationInput): AdviceRelation | undefined {
  let selected = c.selectedActivity;
  if (!selected) {
    const role = c.substance ? AdviceArgumentRole.Substance : c.result ? AdviceArgumentRole.Result : undefined;
    selected = role ? c.frame.args.find(argument => argument.role === role)
      : c.frame.args.find(argument => argument.role === AdviceArgumentRole.Theme) ??
        c.frame.args.find(argument => argument.role === AdviceArgumentRole.Object);
  }
  return selected?.relation ?? c.frame.relation;
}

// A measured activity keeps its elapsed argument and any separately
// selected recurrence. A relative activity or governed Time still has
// its own complete realization.
function renderDurationActivity(c: InstructionActionRealizationInput): string | undefined {
  if (hasRelativeActivityRealization("duration-activity", c)) return undefined;
  const target = c.activity ?? c.substance ?? c.result ?? c.theme;
  if (!target && c.time && c.timeRelation) return undefined;
  let text = c.label + (c.duration ? " " + realizeDurationArgument(c, "") : "");
  if (target) {
    const relation = durationActivityTargetRelation(c);
    if (relation) {
      const phrase = joinLocalizedTokens(c.locale, [localizeAdviceRelation(relation, c.locale) ?? relation, target]);
      text = relationHasSemanticClass(relation, "interval")
        ? text + " " + phrase : joinLocalizedTokens(c.locale, [text, phrase]);
    } else text += " " + target;
  }
  return c.time && !c.timeRelation ? joinLocalizedTokens(c.locale, [text, realizeTimeArgument(c)]) : text;
}

function mannerFollowsVehicle(c: InstructionActionRealizationInput, vehicle?: AdviceArgument): boolean {
  const manner = c.manner && vehicle?.span && c.frame.args.find(arg => arg.role === AdviceArgumentRole.Manner);
  return !!(manner && manner.span && vehicle?.span && vehicle.span.end <= manner.span.start);
}

/** Keep a selected cadence before its own following duration. Other
 * elapsed-action and point-time readings keep their local word order. */
function cadenceBeforeDuration(input: InstructionActionRealizationInput & SelectedTimeInput): boolean {
  const time = input.selectedTime;
  if (!time?.span || !input.duration || input.activity || input.timeRelation ||
      !time.normalized || !(time.normalized.startsWith("frequency/") ||
        time.normalized === "recurrence-interval" ||
        time.coding && isStandardTimingCoding(time.coding))) return false;
  const duration = input.frame.args.find(arg => arg.role === AdviceArgumentRole.Duration);
  return Boolean(duration?.span && time.span.end <= duration.span.start);
}

/** A transfer has a moved object and a destination. A typed
 * Substance can fill either role, according to its own governor. */
function transferArgumentContent(c: InstructionActionRealizationInput) {
  let { theme, destination, amount } = c;
  let destinationRelation: AdviceRelation | undefined;
  let nominal: AdviceArgument | undefined, measured: AdviceArgument | undefined;
  for (const arg of c.frame.args) {
    if (arg.role === AdviceArgumentRole.Amount) measured ??= arg;
    if (!arg.relation && (arg.role === AdviceArgumentRole.Theme || arg.role === AdviceArgumentRole.Object))
      nominal ??= arg;
    if (arg.role === AdviceArgumentRole.Destination && c.destination)
      destinationRelation ??= arg.relation;
    if (arg.role === AdviceArgumentRole.Container && !destination && relationHasSemanticClass(arg.relation, "locative")) {
      destination = arg === c.frame.args.find(value => value.role === AdviceArgumentRole.Container)
        ? c.container : c.translateArgumentConcept(arg);
      destinationRelation = arg.relation;
    }
    if (arg.role !== AdviceArgumentRole.Substance && arg.role !== AdviceArgumentRole.Material) continue;
    if (!arg.relation && !theme) theme = c.translateArgumentConcept(arg);
    if (relationHasSemanticClass(arg.relation, "locative") && !destination) {
      destination = c.translateArgumentConcept(arg);
      destinationRelation = arg.relation;
    }
  }
  // A complete terminology label or opaque noun can include its
  // measured daughter. Both source containment and the actual label
  // must agree before that one occurrence can stand for the Amount.
  if (amount && theme && nominal?.span && measured?.span && measured.text &&
      nominal.span.start <= measured.span.start && measured.span.end <= nominal.span.end) {
    const offset = measured.span.start - nominal.span.start;
    const supplied = theme.slice(offset, offset + measured.text.length);
    if (supplied.toLowerCase() === amount.toLowerCase() &&
        supplied.toLowerCase() === measured.text.toLowerCase()) {
      theme = theme.slice(0, offset) + amount + theme.slice(offset + supplied.length);
      amount = undefined;
    }
  }
  // The moved object and the destination may have different governors.
  // Only the destination supplies the preposition for its own label.
  const relation = destinationRelation ??
    (relationHasSemanticClass(c.frame.relation, "locative") ? c.frame.relation : undefined);
  const preposition = destination && localizeAdviceRelation(relation ?? AdviceRelation.Into, c.locale, "transfer");
  return { theme, destination, amount, preposition };
}

/** A provider may delegate a complete action to the locale renderer.
 * The material, device or duration owns its participants, and a selected
 * temporal Activity still owns its own relation. In a split realization
 * the graph already handles that adjunct and supplies no Activity here. */
function actionTemporalAdjuncts(input: InstructionActionRealizationInput): string | undefined {
  const time = realizeTimeArgument(input);
  const relation = input.selectedActivity?.relation;
  if (!input.activity || !relation || !relationHasSemanticClass(relation, "temporal")) return time;
  return joinLocalizedTokens(input.locale, [time, localizeAdviceRelation(relation, input.locale) ?? relation, input.activity]);
}

function selectedAdjustmentReason(c:InstructionActionRealizationInput){
  if(c.frame.predicate.lemma!=="adjust")return;
  const arg=c.frame.args.find(a=>a.role===AdviceArgumentRole.Object && !!a.coding);
  return arg && (localizedValue(arg.i18n,c.locale) ?? localizedValue(arg.coding?.i18n,c.locale) ?? arg.coding?.display ?? c.translateArgumentConcept(arg));
}
function renderEnglish(realizer: MedicationInstructionActionRealizer, c: InstructionActionRealizationInput): string | undefined {
  switch (realizer) {
    case "source-faithful": {
      if (!/[\u0E00-\u0E7F]/u.test(c.frame.sourceText)) {
        const text = c.frame.sourceText.trim();
        return text ? text.charAt(0).toUpperCase() + text.slice(1) : c.label;
      }
      const basis=selectedAdjustmentReason(c);return basis ? "Adjust according to "+basis : "Adjust use according to symptoms";
    }
    case "container-activity": {
      const container = c.container ?? c.theme;
      const relation = c.frame.relation
        ? localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation
        : "before";
      const time = realizeTimeArgument(c);
      return `${c.label}${container ? ` ${container}` : ""}${c.manner ? ` ${c.manner}` : ""}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}${renderEnglishAccompaniment(c)}${c.activity ? ` ${relation} ${c.activity}` : ""}${time ? ` ${time}` : ""}`;
    }
    case "theme-destination-amount": {
      const { theme, destination, amount, preposition } = transferArgumentContent(c);
      return `${c.label}${theme ? ` ${theme}` : ""}${amount ? ` ${amount}` : ""}${destination ? ` ${preposition} ${destination}` : ""}`;
    }
    case "mix-substance": {
      const { theme, themeAmount, substance, substanceArg, amountArg, additionalCompanions, vehicleRelation,
        coextensiveAmount, primaryAmount, substanceAmount } = mixArgumentContent(c);
      const themeText = theme
        ? ` ${primaryAmount ? `${primaryAmount} of ` : ""}${coextensiveAmount ?? (themeAmount ? `${themeAmount} of ${theme}` : theme)}`
        : primaryAmount || coextensiveAmount || themeAmount
          ? " " + (primaryAmount ?? coextensiveAmount ?? themeAmount) : "";
      const amountText = substanceAmount ? substanceAmount +
        (substance ? amountArg?.conceptId && !substanceArg?.quantity ? " of " : " " : "") : "";
      const materialRelation = vehicleRelation &&
        (relationHasSemanticClass(vehicleRelation, "accompaniment") ||
          relationHasSemanticClass(vehicleRelation, "locative"))
        ? localizeAdviceRelation(vehicleRelation, c.locale) ?? vehicleRelation
        : "with";
      const time = actionTemporalAdjuncts(c);
      let companionsText = "";
      if (additionalCompanions) for (const arg of additionalCompanions) {
        const { amount, text } = instructionCompanionContent(c, arg);
        const relation = localizeAdviceRelation(arg.relation!, c.locale) ?? arg.relation;
        if (amount || text) companionsText += ` ${relation} ${amount ?? ""}${amount && text ? " " : ""}${text ?? ""}`;
      }
      const modifier = c.manner ? " " + c.manner : "";
      const vehicle = substance || substanceAmount ? ` ${materialRelation} ${amountText}${substance ?? ""}` : "";
      const tail = mannerFollowsVehicle(c, substanceArg) ? vehicle + modifier : modifier + vehicle;
      const duration = cadenceBeforeDuration(c) ? " " + realizeDurationArgument(c, "for ") : "";
      return c.label + themeText + tail + companionsText + (time ? " " + time : "") + duration;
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
      const product = measuredProduct(c);
      const time = realizeTimeArgument(c);
      const object = product ? undefined : siteRelationObject(c);
      const nominal = product?.text ? ` ${c.amount} of ${product.text}`
        : `${object ? ` ${object}` : ""}${c.amount ? ` ${c.amount}` : ""}`;
      return `${c.label}${nominal}${renderEnglishAccompaniment(product?.context ?? c, true)}${time ? ` ${time}` : ""}`;
    }
    case "prime": {
      const object = c.theme ?? c.container;
      const time = actionTemporalAdjuncts(c);
      return `${c.label}${object ? ` ${object}` : ""}${c.amount ? ` with ${c.amount}` : ""}${c.material ? ` ${c.material}` : ""}${time ? ` ${time}` : ""}`;
    }
    case "amount-duration": {
      const direct = c.selectedObject?.role === AdviceArgumentRole.Material ? c.material
        : c.selectedObject?.role === AdviceArgumentRole.Substance ? c.substance : c.theme;
      const relationTarget = c.activity;
      const relation = relationHasGrammarFeature(c.frame.relation, "activityFallback")
        ? localizeAdviceRelation(c.frame.relation, c.locale) : undefined;
      const initial = c.selectedManner && c.frame.args[0] === c.selectedManner;
      const offset = !c.duration && c.selectedActivity?.quantity &&
        (c.frame.relation === AdviceRelation.Before || c.frame.relation === AdviceRelation.After) &&
        c.selectedActivity.relation === c.frame.relation
        ? translatedQuantity(c.selectedActivity.quantity, c.locale) : undefined;
      const base = `${c.label}${initial && c.manner ? ` ${c.manner}` : ""}${direct ? ` ${direct}` : ""}${c.amount ? ` ${c.amount}` : ""}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}${renderEnglishAccompaniment(c)}`;
      const body = relation && relationTarget ? `${base}${offset ? ` ${offset}` : ""} ${relation} ${relationTarget}` : base;
      const time = realizeTimeArgument(c);
      const qualified = c.manner && !initial ? `${body} ${c.manner}` : body;
      return time ? `${qualified} ${time}` : qualified;
    }
    case "object-duration": {
      const nominal = durationObject(c);
      const object = nominal && c.frame.predicate.semanticClass === "observe" &&
        c.frame.args.some(arg => arg.role === AdviceArgumentRole.Object && arg.relation === AdviceRelation.For)
        ? joinLocalizedTokens(c.locale, [localizeAdviceRelation(AdviceRelation.For, c.locale) ?? AdviceRelation.For, nominal])
        : nominal;
      const time = realizeTimeArgument(c);
      return `${c.label}${object ? ` ${object}` : ""}${c.manner ? ` ${c.manner}` : ""}${renderEnglishAccompaniment(c)}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}${time ? ` ${time}` : ""}`;
    }
    case "object-time": {
      const object = c.theme ?? c.site;
      const time = realizeTimeArgument(c);
      const amount = c.amount ? (c.theme ? " (" + c.amount + ")" : " " + c.amount) : "";
      const site = c.theme && c.site ? " to " + c.site : "";
      return c.label + (object ? " " + object : "") + amount + site +
        (c.duration ? " " + realizeDurationArgument(c, "for ") : "") + (time ? " " + time : "");
    }
    case "separable-object-relation": {
      const object = c.theme ?? c.site;
      const alias = c.definition?.separableAliases?.find((candidate) =>
        !/[\u0E00-\u0E7F]/u.test(candidate.lead + candidate.particle));
      if (!alias) return renderEnglishRelationDuration(c);
      const { target, relation, time } = relationDurationContent(c, ENGLISH_COURSE);
      return `${alias.lead}${object ? ` ${object}` : ""} ${alias.particle}` +
        `${target ? ` ${relation ? relation + " " : ""}${target}` : ""}${time ? ` ${time}` : ""}`;
    }
    case "relation-duration": return renderEnglishRelationDuration(c);
    case "leave-duration": {
      const durationArg = c.frame.args.find((arg) => arg.role === AdviceArgumentRole.Duration);
      const object = c.site || c.container ? siteRelationObject(c) : c.theme;
      const text = object && c.result
        ? `${c.label} ${object} ${c.result}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}`
        : durationArg?.conceptId === "overnight" && c.duration ? `${c.label} on ${c.duration}`
        : `${c.label} on${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}`;
      return c.time ? joinLocalizedTokens(c.locale, [text, realizeTimeArgument(c)]) : text;
    }
    case "duration": {
      const object = c.theme ?? (suppressSite(c) ? undefined : c.site) ?? durationContainer(c);
      const time = actionTemporalAdjuncts(c);
      return `${c.label}${object ? ` ${object}` : ""}${c.manner ? ` ${c.manner}` : ""}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}${time ? ` ${time}` : ""}`;
    }
    case "duration-activity": return renderDurationActivity(c);
    case "activity": {
      if (hasRelativeActivityRealization(realizer, c) || !c.activity && c.time && c.timeRelation) return undefined;
      const base = `${c.label}${c.activity ? ` ${c.activity}` : ""}`;
      return c.duration ? `${base} ${realizeDurationArgument(c, "for ")}` : base;
    }
    default: return undefined;
  }
}

const TH_NEGATED_MODALITY_PREFIX: Partial<Record<AdviceModality, string>> = {
  [AdviceModality.May]: "อาจไม่", [AdviceModality.Can]: "ไม่สามารถ",
  [AdviceModality.Might]: "อาจไม่", [AdviceModality.Could]: "อาจไม่",
  [AdviceModality.Should]: "ไม่ควร", [AdviceModality.Must]: "ห้าม", [AdviceModality.Need]: "ไม่ต้อง"
};
/** Shared stock wording; registered advice/action callbacks keep their own output. */
export function thaiNegatedModalityPrefix(frame: AdviceFrame): string {
  // Descriptive effects express possibility; a directed negation denies permission.
  return frame.modality === AdviceModality.May && frame.predicate.semanticClass !== "effect"
    ? "ห้าม" : (frame.modality && TH_NEGATED_MODALITY_PREFIX[frame.modality]) ?? "ห้าม";
}

export const TH_POSITIVE_MODALITY_PREFIX: Partial<Record<AdviceModality, string>> = {
  [AdviceModality.May]: "อาจ", [AdviceModality.Can]: "สามารถ",
  [AdviceModality.Might]: "อาจ", [AdviceModality.Could]: "อาจ",
  [AdviceModality.Should]: "ควร", [AdviceModality.Must]: "ต้อง", [AdviceModality.Need]: "จำเป็นต้อง"
};

function thaiAsciiSeparated(value: string | undefined): string {
  return value && /^[0-9A-Za-z]/u.test(value) ? ` ${value}` : value ?? "";
}

function renderThaiRelationDuration(c: InstructionActionRealizationInput & SelectedTimeInput): string {
  const { object, target, relation, objectRelation, time, course } = relationDurationContent(c, THAI_COURSE);
  const gap = object && (relation && c.duration || time) && (c.frame.args.length === 2 || c.duration && time) &&
    c.frame.predicate.semanticClass === "repeat" && c.selectedObject?.text === object &&
    /[A-Za-z0-9]$/u.test(object) ? " " : "";
  const duration = target ? `${relation ?? ""}${thaiAsciiSeparated(target)}` : "";
  const cadence = time && retainedTimeNeedsSpace(c.selectedTime, time) && (!gap || duration && !course)
    ? " " + time : time ?? "";
  return `${c.label}${objectRelation ?? ""}${thaiAsciiSeparated(object)}${renderThaiAccompaniment(c)}` +
    thaiAsciiSeparated(c.manner) + gap + (course && time ? cadence + " " + duration : duration + cadence);
}

function thaiDirectTime(time: string, selected?: AdviceArgument, relation?: AdviceRelation, locale = "th"): string | undefined {
  const cadence = directCadenceTime(time, selected, relation, locale);
  if (cadence !== undefined) return cadence;
  if (selected?.quantity && selected.normalized &&
      (relation === AdviceRelation.Before || relation === AdviceRelation.After)) {
    const supplied = localizedValue(selected.i18n, locale);
    const anchor = (supplied && supplied !== selected.normalized
      ? suppliedTimeAnchor(supplied, selected.normalized, locale, selected.quantity, relation) : undefined) ??
      supplied ?? localizedTimeArgument(selected.normalized, locale) ??
      (CLOCK_ARGUMENT.test(selected.normalized) ? selected.normalized : undefined);
    if (anchor) return THAI_COURSE.relativeEvent(time, anchor, relation === AdviceRelation.Before);
  }
  if (selected?.conceptId === "usual-regimen-time") return "ตามเวลาปกติ";
  if (!relation && selected?.conceptId === "after-first-administration" && (selected.quantity?.value !== undefined || selected.quantity?.range)) {
    const anchor = localizedValue(selected.i18n, locale);
    return anchor ? anchor + thaiAsciiSeparated(time) : selected.text || time;
  }
  const authoredWeekday = selected && (relation === undefined || relation === AdviceRelation.On) && localizedValue(selected.i18n, locale) === undefined
    ? localizedWeekdayArgument(selected.text, "th") : undefined;
  if (authoredWeekday && isRecurringWeekdayForm(selected!.text.trim().toLowerCase()))
    return `ทุก${authoredWeekday}`;
  const weekday = localizedWeekdayArgument(time, "th");
  // A named weekly position is not a WHEN predicate. Keep the original
  // day distinct from an immediately preceding clock (20:00:00 ในวันจันทร์).
  if (weekday) return " ใน" + weekday;
  if (CLOCK_ARGUMENT.test(time)) return ` เวลา ${time}`;
  return time === "กลางคืน" ? "ตอนกลางคืน"
    : time === "นอน" || time === "bedtime" ? "ก่อนนอน"
    : !relation || stockTimeArgumentHasMeaning(time, selected, locale) ? time : undefined;
}

function renderThai(realizer: MedicationInstructionActionRealizer, c: InstructionActionRealizationInput & SelectedTimeInput): string | undefined {
  switch (realizer) {
    case "source-faithful": {
      const basis=selectedAdjustmentReason(c);return /[\u0E00-\u0E7F]/u.test(c.frame.sourceText) ? c.frame.sourceText.trim() : basis ? "ปรับตามอาการ"+basis : "ปรับการใช้ตามอาการ";
    }
    case "container-activity": {
      const container = c.container ?? c.theme;
      const relation = c.frame.relation
        ? localizeAdviceRelation(c.frame.relation, c.locale) ?? c.frame.relation
        : "ก่อน";
      const time = realizeTimeArgument(c);
      return `${c.label}${container ?? ""}${thaiAsciiSeparated(c.manner)}${realizeDurationArgument(c, "เป็นเวลา ") ?? ""}${renderThaiAccompaniment(c)}${c.activity ? `${relation}${c.activity}` : ""}${time ?? ""}`;
    }
    case "theme-destination-amount": {
      const { theme, destination, amount, preposition } = transferArgumentContent(c);
      return `${c.label}${theme ?? ""}${destination ? `${preposition}${destination}` : ""}${amount ? ` ${amount}` : ""}`;
    }
    case "mix-substance": {
      const { theme, themeAmount, substance, substanceArg, amountArg, additionalCompanions, vehicleRelation,
        coextensiveAmount, primaryAmount, substanceAmount } = mixArgumentContent(c);
      const themeText = theme ? (coextensiveAmount ??
        `${theme}${themeAmount ? ` ${themeAmount}` : ""}${primaryAmount ? ` ${primaryAmount}` : ""}`) : primaryAmount ?? coextensiveAmount ?? themeAmount ?? "";
      const amountSeparator = substanceArg?.quantity ? " " : amountArg?.conceptId ? "" : " ";
      const materialRelation = vehicleRelation === AdviceRelation.Without
        ? "โดยไม่ใช้"
        : vehicleRelation && relationHasSemanticClass(vehicleRelation, "locative")
          ? localizeAdviceRelation(vehicleRelation, c.locale) ?? vehicleRelation
          : themeText ? "กับ" : vehicleRelation === AdviceRelation.With ? "ด้วย" : "";
      const substanceText = substance || substanceAmount
        ? `${materialRelation}${substance ?? ""}${substanceAmount ? (substance ? amountSeparator : "") + substanceAmount : ""}` : "";
      const time = actionTemporalAdjuncts(c);
      let companionsText = "";
      if (additionalCompanions) for (const arg of additionalCompanions) {
        const { amount, text } = instructionCompanionContent(c, arg);
        const relation = arg.relation === AdviceRelation.Without ? "โดยไม่ใช้"
          : relationHasSemanticClass(arg.relation, "locative")
            ? localizeAdviceRelation(arg.relation!, c.locale) ?? arg.relation : "กับ";
        if (amount || text) companionsText += `${relation}${text ?? ""}${text && amount ? " " : ""}${amount ?? ""}`;
      }
      const direct = primaryAmount && !theme && !substanceText ? thaiAsciiSeparated(themeText) : themeText;
      const modifier = thaiAsciiSeparated(c.manner);
      const tail = mannerFollowsVehicle(c, substanceArg) ? substanceText + modifier : modifier + substanceText;
      const duration = cadenceBeforeDuration(c) ? " " + realizeDurationArgument(c, "เป็นเวลา ") : "";
      return c.label + direct + tail + companionsText + (time ?? "") + duration;
    }
    case "site-relation": {
      const nominal = siteRelationObject(c);
      // An explicitly disambiguated lexical head must stay independently
      // segmentable from the following anatomical nominal. No source parse
      // or clinical decision is made by the Thai presentation adapter.
      const object = nominal && !c.amount && c.definition?.roundtripI18n?.th===c.label
        ? " "+nominal : nominal;
      const amount = thaiAsciiSeparated(c.amount);
      const activity = siteRelationActivity(c);
      const relationTarget = c.time ?? activity;
      const manner = c.manner ?? "";
      const substance = renderThaiAccompaniment(c);
      const elapsed = c.duration ? realizeDurationArgument(c, "เป็นเวลา ") : "";
      const result = c.result ? `ให้${c.result}` : "";
      if (relationTarget) {
        const target = object && (!c.site || !suppressSite(c)) ? object : "";
        if (c.time) {
          const timePhrase = realizeTimeArgument(c);
          const suffix = c.selectedTime?.authoredPhrase && !c.selectedTime.normalized && !c.selectedTime.i18n &&
            !c.selectedTime.relation && timePhrase === c.selectedTime.text
            ? thaiAsciiSeparated(timePhrase) : timePhrase;
          return `${c.label}${amount}${target}${manner}${elapsed}${substance}${result}${suffix}${activity ?? ""}`;
        }
        return `${c.label}${amount}${target}${manner}${elapsed}${substance}${result}${activity}`;
      }
      if (object) return `${c.label}${amount}${object}${manner}${elapsed}${substance}${result}`;
      return `${c.label}${amount}${manner}${elapsed}${substance}${result}`;
    }
    case "object-amount-material": {
      const product = measuredProduct(c);
      const object = product ? thaiAsciiSeparated(product.text) : siteRelationObject(c);
      const time = realizeTimeArgument(c);
      return `${c.label}${object ?? ""}${c.amount ? ` ${c.amount}` : ""}${renderThaiAccompaniment(product?.context ?? c, true)}${time ?? ""}`;
    }
    case "prime": {
      const object = c.theme ?? c.container;
      const time = actionTemporalAdjuncts(c);
      const fallback = medicationInstructionActionLocaleRealizerConfig(c.realizerConfig, c.locale)?.fallbackObject ?? "";
      // A named device may have its own measured WITH complement.
      // Keep its governor distinct from a following temporal adjunct.
      const lead = object && c.amount && !c.material && c.frame.relation === AdviceRelation.With
        ? thaiAccompanimentRelation(c.frame.relation, c.locale) : "";
      return `${c.label}${object ?? fallback}${c.amount ? `${lead} ${c.amount}` : ""}${c.material ? ` ${c.material}` : ""}${time ?? ""}`;
    }
    case "amount-duration": {
      const direct = c.selectedObject?.role === AdviceArgumentRole.Material ? c.material
        : c.selectedObject?.role === AdviceArgumentRole.Substance ? c.substance : c.theme;
      const relationTarget = c.activity;
      const relation = relationHasGrammarFeature(c.frame.relation, "activityFallback")
        ? localizeAdviceRelation(c.frame.relation, c.locale) : undefined;
      const initial = c.selectedManner && c.frame.args[0] === c.selectedManner;
      const offset = !c.duration && c.selectedActivity?.quantity &&
        (c.frame.relation === AdviceRelation.Before || c.frame.relation === AdviceRelation.After) &&
        c.selectedActivity.relation === c.frame.relation
        ? translatedQuantity(c.selectedActivity.quantity, c.locale) : undefined;
      const base = `${c.label}${initial ? thaiAsciiSeparated(c.manner) : ""}${thaiAsciiSeparated(direct)}${c.amount ? ` ${c.amount}` : ""}${c.duration ? ` ${realizeDurationArgument(c, "นาน ")}` : ""}${renderThaiAccompaniment(c)}`;
      const body = relation && relationTarget ? `${base}${offset ? ` ${offset}` : ""}${relation}${relationTarget}` : base;
      const time = realizeTimeArgument(c);
      const qualified = c.manner && !initial ? `${body} ${c.manner}` : body;
      return time ? `${qualified}${time}` : qualified;
    }
    case "object-duration": {
      const object = durationObject(c);
      const time = realizeTimeArgument(c);
      const delay = c.duration && c.frame.args.find(isElapsedRepeatReference);
      const duration = delay ? (localizeAdviceRelation(delay.relation!, c.locale, "duration") ?? delay.relation) +
        thaiAsciiSeparated(c.duration) : c.duration ? " " + realizeDurationArgument(c, "") : "";
      return `${c.label}${thaiAsciiSeparated(object)}${c.manner ?? ""}${renderThaiAccompaniment(c)}${duration}${thaiAsciiSeparated(time)}`;
    }
    case "object-time": {
      const object = c.theme ?? c.site;
      const time = realizeTimeArgument(c);
      const amount = c.amount ? " " + c.amount : "";
      const site = c.theme && c.site ? "บริเวณ" + c.site : "";
      // A retained foreign nominal needs its own word boundary beside
      // a localized clock. Keep translated Thai nominals attached.
      const gap = time && object && !amount && !site && !c.duration && /[A-Za-z0-9]$/u.test(object) ? " " : "";
      return c.label + thaiAsciiSeparated(object) + amount + site +
        (c.duration ? " " + realizeDurationArgument(c, "") : "") + gap + (time ?? "");
    }
    case "separable-object-relation": {
      const object = c.theme ?? c.site;
      const alias = c.definition?.separableAliases?.find((candidate) =>
        /[\u0E00-\u0E7F]/u.test(candidate.lead + candidate.particle));
      if (!alias) return renderThaiRelationDuration(c);
      const { target, relation, time } = relationDurationContent(c, THAI_COURSE);
      return `${alias.lead}${object ?? ""}${alias.particle}` +
        `${target ? `${relation ?? ""}${thaiAsciiSeparated(target)}` : ""}${time ?? ""}`;
    }
    case "relation-duration": return renderThaiRelationDuration(c);
    case "leave-duration": {
      const durationArg = c.frame.args.find((arg) => arg.role === AdviceArgumentRole.Duration);
      const object = c.site || c.container ? siteRelationObject(c) : c.theme;
      const text = object && c.result
        ? `${c.label}โดยที่${object}${c.result}อยู่${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""}`
        : durationArg?.conceptId === "overnight" && c.duration ? `${c.label}${c.duration}`
        : `${c.label}${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""}`;
      return c.time ? joinLocalizedTokens(c.locale, [text, realizeTimeArgument(c)]) : text;
    }
    case "duration": {
      const object = c.theme ?? (suppressSite(c) ? undefined : c.site) ?? durationContainer(c);
      // A verb that entails a generic site still keeps a more specific site
      // as a qualifier; retain its full translated label, including laterality.
      const qualifier = !c.theme && c.site && object &&
        medicationInstructionActionLocaleRealizerConfig(c.realizerConfig, c.locale)?.suppressSiteConcepts?.length;
      const time = actionTemporalAdjuncts(c);
      return `${c.label}${qualifier ? ` (${object})` : thaiAsciiSeparated(object)}${thaiAsciiSeparated(c.manner)}${c.duration ? ` ${realizeDurationArgument(c, "")}` : ""}${time ?? ""}`;
    }
    case "duration-activity": return renderDurationActivity(c);
    case "activity": {
      if (hasRelativeActivityRealization(realizer, c) || !c.activity && c.time && c.timeRelation) return undefined;
      const base = suppressActivity(c) || !c.activity ? c.label : `${c.label}${c.activity}`;
      return c.duration ? `${base}${realizeDurationArgument(c, "เป็นเวลา ")}` : base;
    }
    default: return undefined;
  }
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

/** A stated effect has no patient addressee. Only the stock continuations
 * supply that subject or command prefix. A registered continuation retains
 * its original receiver and all three arguments. */
export function selectedConditionalContinuation(
  adapter: InstructionActionLocaleAdapter, text: string, imperative: boolean,
  precedingText: string, effect?: boolean
): string {
  if (!effect) return adapter.conditionalContinuation(text, imperative, precedingText);
  const continuation = adapter.conditionalContinuation;
  if (continuation === EN_ADAPTER.conditionalContinuation) return ", " + lowerInitial(text);
  return Reflect.apply(continuation, adapter,
    [text, continuation === TH_ADAPTER.conditionalContinuation ? false : imperative, precedingText]);
}

const EN_ADAPTER: InstructionActionLocaleAdapter = {
  objectReferenceForms:stockObjectReferenceForms,
  locale: "en",eventPositionTerms:EN_EVENT_POSITION_TERMS,
  removeAmountLinker: text => text.replace(/^\s*of\s+/i, ""),
  hasContrastiveNominal: text => /\b(?:new|replacement|another|fresh)\b/i.test(text),
  materialQualifier: { position: "before", compose: (head, modifier, partitive) => lowerInitial(modifier) + (partitive ? " of " : " ") + head },
  composeAttributiveSite: (_head, _qualifiers, source) => source,
  bodySiteObject: renderBodySiteObject,
  matchedSiteObject(text, object) {
    const article = /^the\s+/iu.exec(object)?.[0] ?? "";
    const plural = pluralizeBodySiteText(object.slice(article.length));
    return plural.toLowerCase() === text.toLowerCase() ? article + plural : object;
  },
  bodySiteDisplay: featureDisplayText,
  bodySiteNominalModifiers: applyBodySiteNominalModifiersEnglish,
  bodySiteLaterality: (text, laterality) => laterality === "both"
    ? `both ${pluralizeBodySiteText(text)}` : `${laterality} ${text}`,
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
  civilDayIntroducer:"on",
  directTime: englishDirectTime,
  withAuthoredDirections: ENGLISH_COURSE.withAuthoredDirections,
  directionQualifier(source) {
    if (/^as\s+directed\s+by\s+\S/iu.test(source)) return "attributed";
    if (/^as\s+directed$/iu.test(source)) return "bare";
  },
  qualifiedObjectNominal(source) {
    const ref=selectedReferenceEdge(source,englishObjectReferenceForms,true);if(ref)return ref;
    const match = /^(the|an?)\s+(.+)$/iu.exec(source);
    if(match)return {head:match[2],determiner:match[1].toLowerCase()==="the"?"definite":"indefinite"};
  },
  realizeObjectDeterminer(head, determiner) {
    if (determiner === "another") return "another " + head;
    if (determiner === "other") return "the other " + head;
    if (determiner === "different") return "a different " + head;
    if (determiner === "proximal") return "this " + head;
    if (determiner === "restrictive") return `only ${head}`;
    // A site-reference label may already carry its default definite article.
    if (determiner === "distal") return `that ${head.replace(/^(?:the|an?)\s+/iu, "")}`;
    const word = determiner === "addressee" ? "your" : determiner === "definite" ? "the" : "a";
    return `${word} ${head}`;
  },
  selectLexicalRealization(input) {
    // A reciprocal Manner takes plural agreement for a direct, unqualified
    // anatomical noun. Only the registered plural of the same Coding can
    // replace its bare stock form. There is no dose or laterality change.
    if (input.site && input.selectedManner && isReciprocalManner(input.selectedManner)) {
      const direct = input.frame.args[0];
      const stock = direct?.role === AdviceArgumentRole.Site && !direct.relation &&
        direct.coding?.system === SNOMED_SYSTEM && DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(direct.text)];
      if (stock && stock.text && stock.coding?.code === direct.coding?.code &&
          (input.site === stock.text || input.site === "the " + stock.text)) {
        const plural = pluralizeBodySiteText(stock.text);
        if (DEFAULT_BODY_SITE_SNOMED[plural]?.coding?.code === direct.coding?.code)
          input = { ...input, site: plural };
      }
    }
    // Keep an authored article only when it selects the same direct noun.
    const realizer = input.frame.predicate.realizer ?? input.definition?.realizer ?? "default";
    if (input.container && (realizer === "object-duration" || realizer === "default" || realizer === "duration")) {
      const target = input.frame.args.find(arg => arg.role === AdviceArgumentRole.Container);
      if (target && !target.relation &&
          articleSelectsInstructionObject("en", target.text, input.frame.predicate.lemma, input.container))
        input = { ...input, container: target.text };
    }
    const finiteLabel = input.frame.modality === undefined && input.frame.polarity !== AdvicePolarity.Negate &&
      localizedValue(input.frame.predicate.i18n, input.locale) === undefined
      ? medicationInstructionActionLocaleRealizerConfig(input.realizerConfig, input.locale)?.finiteUnmodalLabel
      : undefined;
    const transitiveWithhold = (input.theme || input.site || input.amount ||
      input.container && input.frame.args.some(arg => arg.role === AdviceArgumentRole.Container && !arg.relation)) &&
      input.frame.predicate.lemma === "withhold-administration" &&
      localizedValue(input.frame.predicate.i18n, input.locale) === undefined &&
      input.label === getMedicationInstructionAction("withhold-administration")?.display
      ? "Withhold" : undefined;
    // A bare oral Take prohibition must remain distinguishable from a
    // prohibition of the non-oral administration beside it. Explicit objects
    // and caller-selected action wording keep their existing realization.
    const bareOralProhibition = input.frame.polarity === AdvicePolarity.Negate &&
      !input.selectedObject && !input.theme && !input.site && !input.amount &&
      input.definition?.code === "take" && !hasSelectedActionWording(input.frame, input.locale) &&
      routeCodeFromCodings(input.frame.predicate.codings) === RouteCode["Oral route"]
      ? "Take by mouth" : undefined;
    const label = stockObjectHead(input, "en") ?? bareOralProhibition ?? finiteLabel ?? transitiveWithhold;
    return label ? { ...input, label } : input;
  },
  render: renderEnglish,
  renderNegated(c: InstructionActionRealizationInput & SelectedTimeInput, completeAction) {
    if (c.completeActionNegated && completeAction) return completeAction;
    let object = c.site ?? c.theme ?? c.substance ?? c.material ?? opaqueResultText(c);
    const relationTarget = c.activity ?? c.time;
    const prefix = c.modalityText ? c.modalityText + " not " :
      (c.frame.modality && EN_NEGATED_MODALITY_PREFIX[c.frame.modality]) ?? "Do not ";
    const basis=selectedAdjustmentReason(c);if(basis)return prefix+"adjust according to "+basis;
    const selectedWording = hasSelectedActionWording(c.frame, c.locale);
    // An authored "avoid" governs a gerund operand ("avoid driving or
    // operating machinery"); a finite "Do not operating" is not English.
    if (completeAction && !c.modalityText && !c.frame.modality && /^avoid\s/iu.test(c.frame.sourceText) &&
        /^\p{L}{3,}ing\b/u.test(completeAction)) return `Avoid ${completeAction}`;
    if (completeAction) return prefix + (selectedWording ? completeAction : lowerInitial(completeAction));
    const label = selectedWording ? c.label : c.label.toLowerCase();
    const objectRelation = object ? selectedActionSiteRelation(c.frame) : undefined;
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
    if (relationTarget && (c.selectedActivity?.relation ?? c.frame.relation) === AdviceRelation.Without) {
      if (c.timeWasRendered !== undefined && !c.activity && c.time) c.timeWasRendered = true;
      const relation = localizeAdviceRelation(AdviceRelation.Without, c.locale) ?? "without";
      return `${head}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""} ${relation} ${relationTarget}`;
    }
    const temporalRelation = c.activity ? c.selectedActivity?.relation ?? c.frame.relation
      : c.time ? c.timeRelation : c.frame.relation;
    if (relationTarget && relationHasGrammarFeature(temporalRelation, "negatedRelationTarget")) {
      if (!c.activity && c.selectedTime?.quantity) {
        const time = realizeTimeArgument(c);
        if (time) return `${head}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""} ${time}`;
      }
      if (c.timeWasRendered !== undefined && !c.activity && c.time) c.timeWasRendered = true;
      const relation = localizeAdviceRelation(temporalRelation, c.locale) ?? temporalRelation;
      const renderedTime = c.activity ? realizeTimeArgument(c) : undefined;
      const localTime = renderedTime ? ` ${renderedTime}` : "";
      return `${head}${c.duration ? ` ${realizeDurationArgument(c, "for ")}` : ""}${localTime} ${relation} ${relationTarget}`;
    }
    if (cadenceBeforeDuration(c)) {
      const time = realizeTimeArgument(c);
      if (time) return head + " " + time + " " + realizeDurationArgument(c, "for ");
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
  conditionAspects: {
    persists: finiteConditionAffix([{surface:"persist",plural:true},"persists",{surface:"continue",plural:true},"continues",{surface:"remain",plural:true},"remains"],"after",true,"iu",/^.+$/u),
    worsens: finiteConditionAffix([{surface:"worsen",plural:true},"worsens",{surface:"get worse",plural:true},"gets worse"],"after",true,"iu",/^.+$/u)
  },
  parseConditionPersistence(body) {
    const nominal = conditionAspectBody(body, this.conditionAspects?.persists);
    return nominal === undefined ? { body, persists: false } : { body: nominal, persists: true };
  },
  renderConditionBody(base, conditionForm, persists) {
    if (!persists) return lowerInitial(conditionForm ?? base);
    const subject = /^[A-Z]{2}/u.test(base) ? base : lowerInitial(base);
    return subject + " persists";
  },
  renderConditionMeasurement(condition, normalized, preserveAuthoredWording = true) {
    return realizeMedicationMeasurement(condition, ENGLISH_COURSE, preserveAuthoredWording, normalized);
  },
  parseConditionWorsening(body) {
    return conditionAspectBody(body, this.conditionAspects?.worsens);
  },
  renderConditionWorsening(body) { return `${body} worsens`; },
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
  postposedCondition(text) { return ` ${text}`; },
  sequenceSeparator(sharedGuard, implicit, sameAuthoredClause) { return implicit && !sharedGuard ? "; " : sharedGuard || sameAuthoredClause ? ", then " : "; then "; },
  coordinatedAdviceSeparator(moreSiblings) { return moreSiblings ? ", " : " and "; },
  affirmativeAlternativePrefix: "do ",
  continuationText(text, understood) { return understood ? lowerInitial(text) : text; }
};

// Thai selects the stock Apply verb from the already resolved dosage form.
// Explicit labels remain with the caller that selected them.
export function selectThaiApplyLabel(
  actionCode: string | undefined,
  label: string,
  unit?: string,
  args?: readonly AdviceArgument[]
): string | undefined {
  if (actionCode !== "apply" || label !== getMedicationInstructionAction("apply")?.i18n?.th) return undefined;
  const patch = unit === "patch" || args?.some(arg =>
    (arg.role === AdviceArgumentRole.Object || arg.role === AdviceArgumentRole.Theme) &&
      (arg.conceptId === "patch" || arg.conceptId === "transdermal-patch"));
  if (!patch) return undefined;
  const specialized = getMedicationInstructionAction("apply_patch");
  // This lexical synonym selects a route of its own. Do not introduce
  // its competing route when the original Action already specifies another.
  const route = args?.find(a => a.role === AdviceArgumentRole.Route);
  return route && (!route.coding || routeCodeFromCodings([route.coding]) !== specialized?.methodRouteOverride)
    ? undefined : specialized?.i18n?.th;
}

export function applyBodySiteNominalModifiersThai(
  translatedBase: string,
  modifierWords: readonly string[] | undefined
): string {
  if (!modifierWords?.length) return translatedBase;
  const prefixes: string[] = [], sides: string[] = [], attributes: string[] = [], focus: string[] = [];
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
      (BODY_SITE_POSTPOSITIVE_MODIFIERS.has(word) ? focus : localizedSiteAttributePrecedes(word,"th") ? prefixes : attributes).push(translated);
    }
  }
  return prefixes.join("") + translatedBase + sides.join("") + THAI_COURSE.joinList(attributes) + focus.join("");
}

// A stock nominal can realize the selected side without publishing a new
// property on a callback receiver. A supplied hook keeps its actual receiver.
type SiteWording = Pick<InstructionActionLocaleAdapter, "bodySiteNominalModifiers" | "bodySiteLaterality">;
const TH_SITE_WORDING: SiteWording = {
  bodySiteNominalModifiers: applyBodySiteNominalModifiersThai,
  bodySiteLaterality(text, laterality) {
    // Apply the registered suffix only to a known Thai nominal. A supplied
    // complete phrase remains authoritative even beside a broader Coding.
    const nominal = DEFAULT_BODY_SITE_SNOMED[normalizeBodySiteKey(text)];
    if (!nominal?.coding || nominal.i18n?.th !== text) return text;
    const suffix = BODY_SITE_LATERALITIES.find(side => side.textPrefix === laterality)?.localeSuffixes.th[0];
    return suffix && !text.endsWith(suffix) ? text + suffix : text;
  },
};

/** A declined modifier still has its registered wording. Invoke the
 * selected provider on its own adapter, once, before any native fallback. */
export function selectedSiteModifierText(
  adapter: InstructionActionLocaleAdapter, head: string, modifiers: readonly string[]
): string | undefined {
  const selected = adapter.bodySiteNominalModifiers?.(head, modifiers);
  if (selected?.trim()) return selected;
  const native = getNativeInstructionActionLocaleAdapter(adapter.locale);
  if (native?.bodySiteNominalModifiers !== adapter.bodySiteNominalModifiers)
    return native?.bodySiteNominalModifiers?.(head, modifiers);
}

export function selectedSiteWording(adapter: InstructionActionLocaleAdapter): SiteWording {
  return adapter.bodySiteNominalModifiers === applyBodySiteNominalModifiersThai &&
    !("bodySiteLaterality" in adapter) ? TH_SITE_WORDING : adapter;
}

const TH_ADAPTER: InstructionActionLocaleAdapter = {
  objectReferenceForms:stockObjectReferenceForms,
  locale: "th",eventPositionTerms:TH_EVENT_POSITION_TERMS,
  untilPoint: { clock: "จนถึงเวลา ", event: "จนถึง" },
  bodySiteNominalModifiers: applyBodySiteNominalModifiersThai,
  materialQualifier: { position: "after", compose: (head, modifier) => head + modifier },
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
    // The measurement template preserves even an untranslated product
    // name intact. The surrounding amount and instrument can be localized.
    const measured = frame.predicate.realizer === "object-amount-material" && measuredProductArgument(frame);
    return frame.args.some(argument => {
      if (argument === measured) return false;
      if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme) return false;
      if (argument.quantity || localizedValue(argument.i18n, locale)) return false;
      const source = (argument.text ?? argument.normalized ?? "").trim();
      if (!source || !/[A-Za-z]/u.test(source) || inferMedicationLocale(source, "en") === "th") return false;
      return translateArgument(argument, locale) === (argument.normalized ?? argument.text);
    });
  },
  civilDayIntroducer:"วันที่",
  directTime: thaiDirectTime,
  withAuthoredDirections: THAI_COURSE.withAuthoredDirections,
  directionQualifier(source) {
    if (/^ตามคำแนะนำ\s*ของ\s*\S/u.test(source)) return "attributed";
    if (source === "ตามคำแนะนำ") return "bare";
  },
  qualifiedObjectNominal(source, actionHead) {
    if (source === "นี้" && actionHead.endsWith("ยา"))
      return { head: "ยา", determiner: "proximal", productReference: true, incorporatedHeadLength: "ยา".length };
    const ref=selectedReferenceEdge(source,thaiObjectReferenceForms,false);if(ref)return ref;
    if(!/^ของ\s*คุณ$/u.test(source))return;
    const head = "แพทย์";
    return actionHead.endsWith(head) ? { head, determiner: "addressee", incorporatedHeadLength: head.length } : undefined;
  },
  realizeObjectDeterminer(head, determiner) {
    if (determiner === "another" || determiner === "other") return head + "อีกตัว";
    if (determiner === "different") return head + "ชนิดอื่น";
    if (determiner === "proximal") return head + "นี้";
    if (determiner === "restrictive") return `เฉพาะ${head}`;
    return determiner === "distal" ? `${head}นั้น` : determiner === "addressee" ? `${head}ของคุณ` : head;
  },
  selectLexicalRealization(input) {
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
    // The stock Thai Close label incorporates eyes. A direct Container
    // takes the bare verb, while configured action labels remain intact.
    if (input.definition?.code === "close" && durationContainer(input) &&
        input.label === localizedValue(getMedicationInstructionAction("close")?.i18n, input.locale))
      return { ...input, label: "ปิด" };
    // The selected physical grasp sense has its own contextual coding.
    // Breath retention, medication holds and custom labels stay distinct.
    if (input.frame.predicate.semanticClass === "retain" && input.definition?.code === "hold" &&
        !hasSelectedActionWording(input.frame, input.locale) &&
        input.frame.predicate.codings?.some(coding => coding.system === "https://en-word.net/" &&
          coding.code === "oewn-01219234-v") &&
        input.frame.args.some(arg => !arg.relation &&
          (arg.role === AdviceArgumentRole.Container || arg.role === AdviceArgumentRole.Object)))
      return { ...input, label: "ถือ" };
    // The stock Thai withholding verb already names the administration.
    // Only its bare stock dose is incorporated. A particular dose slot,
    // a quantity or a supplied label must still realize its own object.
    if (input.frame.predicate.semanticClass === "withhold-administration" && input.theme &&
        input.label === localizedValue(getMedicationInstructionAction("withhold-administration")?.i18n, input.locale)) {
      const target = input.selectedObject ?? input.frame.args.find(arg => arg.role === AdviceArgumentRole.Object);
      if (target?.conceptId === "medication-dose" && !target.relation && !target.quantity &&
          (!target.components?.length || medicationDoseSlotQualifier(target))) {
        if (!target.components?.length && input.theme === localizedValue(getMedicationInstructionConcept("medication-dose")?.i18n, input.locale))
          return { ...input, theme: undefined };
        // A Thai dose nominal headed by ยา supplies the head of the object itself.
        if (input.theme.startsWith("ยา")) return { ...input, label: "งดการให้" };
      }
    }
    const patchLabel = selectThaiApplyLabel(input.frame.predicate.lemma, input.label, unit, input.frame.args);
    const label = stockObjectHead(input, "th") ?? patchLabel;
    const realized = classifier || label
      ? { ...input, ...(classifier ? { manner: `ทั้ง${classifier}` } : {}), ...(label ? { label } : {}) }
      : input;
    if (realized.frame.predicate.semanticClass !== "avoidance" || !realized.site) return realized;
    return {
      ...realized,
      label: "หลีกเลี่ยง",
      site: realized.site.startsWith("บริเวณ") ? realized.site : `บริเวณ${realized.site}`
    };
  },
  render: renderThai,
  renderNegated(c: InstructionActionRealizationInput & SelectedTimeInput, completeAction) {
    if (c.completeActionNegated && completeAction) return completeAction;
    let object = c.site ?? c.theme ?? c.substance ?? c.material ?? opaqueResultText(c);
    const relationTarget = c.activity ?? c.time;
    const prefix = c.modalityText
      ? c.frame.modality === AdviceModality.Must ? c.modalityText + "ไม่" : "ไม่" + c.modalityText
      : thaiNegatedModalityPrefix(c.frame);
    const basis=selectedAdjustmentReason(c);if(basis)return prefix+"ปรับตามอาการ"+basis;
    if (completeAction) return prefix + completeAction;
    const objectRelation = object ? selectedActionSiteRelation(c.frame) : undefined;
    if (objectRelation && relationHasGrammarFeature(objectRelation, "negatedObjectAttachment")) {
      const relation = localizeAdviceRelation(objectRelation, c.locale) ?? objectRelation;
      const attachment = negatedAttachmentArguments(c);
      object = `${attachment.theme ?? ""}${relation}${attachment.target}`;
    }
    const head = `${prefix}${c.label}${object ?? ""}${thaiAsciiSeparated(c.manner)}`;
    if (relationTarget && (c.selectedActivity?.relation ?? c.frame.relation) === AdviceRelation.Without) {
      if (c.timeWasRendered !== undefined && !c.activity && c.time) c.timeWasRendered = true;
      const relation = localizeAdviceRelation(AdviceRelation.Without, c.locale) ?? "โดยไม่";
      return `${head}${realizeDurationArgument(c, "เป็นเวลา ") ?? ""}${relation}${relationTarget}`;
    }
    const temporalRelation = c.activity ? c.selectedActivity?.relation ?? c.frame.relation
      : c.time ? c.timeRelation : c.frame.relation;
    if (relationTarget && relationHasGrammarFeature(temporalRelation, "negatedRelationTarget")) {
      if (!c.activity && c.selectedTime?.quantity) {
        const time = realizeTimeArgument(c);
        if (time) return `${head}${realizeDurationArgument(c, "เป็นเวลา ") ?? ""}${time}`;
      }
      if (c.timeWasRendered !== undefined && !c.activity && c.time) c.timeWasRendered = true;
      const relation = localizeAdviceRelation(temporalRelation, c.locale) ?? temporalRelation;
      const localTime = c.activity ? realizeTimeArgument(c) ?? "" : "";
      return `${head}${realizeDurationArgument(c, "เป็นเวลา ") ?? ""}${localTime}${relation}${relationTarget}`;
    }
    if (cadenceBeforeDuration(c)) {
      const time = realizeTimeArgument(c);
      if (time) return head + time + " " + realizeDurationArgument(c, "เป็นเวลา ");
    }
    if (c.duration) return `${head}${realizeDurationArgument(c, "เป็นเวลา ")}`;
    const fallback = object === undefined ? c.activity ?? realizeTimeArgument(c) : undefined;
    return `${head}${fallback ?? ""}`;
  },
  applyPositiveModality(text, frame, modalityText) {
    if (!frame.modality) return text;
    const prefix = modalityText ?? TH_POSITIVE_MODALITY_PREFIX[frame.modality];
    if (!prefix || text.trim().toLowerCase().startsWith(prefix.trim().toLowerCase())) return text;
    return `${prefix}${text}`;
  },
  conditionAspects: {
    persists: finiteConditionAffix(["ยัง"],"before",false,"u"),
    worsens: finiteConditionAffix(["มากขึ้น","แย่ลง"],"after",false,"u",/^.+$/u)
  },
  parseConditionPersistence(body) {
    const nominal = conditionAspectBody(body, this.conditionAspects?.persists);
    return nominal === undefined ? { body, persists: false } : { body: nominal, persists: true };
  },
  renderConditionBody(base, conditionForm, persists) {
    const body = conditionForm ?? base;
    return persists ? `ยัง${body}` : body;
  },
  renderConditionMeasurement(condition, normalized, preserveAuthoredWording = true) {
    return realizeMedicationMeasurement(condition, THAI_COURSE, preserveAuthoredWording, normalized);
  },
  parseConditionWorsening(body) {
    return conditionAspectBody(body, this.conditionAspects?.worsens);
  },
  renderConditionWorsening(body) { return body + "มากขึ้น"; },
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
  joinConditionLead(lead, body) { return `${lead}${body}`.trim(); },
  conditionalContinuation(text, imperative, precedingText) {
    const continuation = `${imperative && !text.trim().startsWith("ให้") ? "ให้" : ""}${text}`;
    return precedingText && !/[\u0E00-\u0E7F]$/u.test(precedingText.trim()) ? " " + continuation : continuation;
  },
  postposedCondition(text, precedingText) {
    // The realized action head owns joining even when its tail is a clock or
    // opaque material; a Latin fallback action still needs a word boundary.
    return inferMedicationLocale(text.charAt(0), "en") === "th" &&
      (precedingText === undefined || inferMedicationLocale(precedingText.charAt(0), "en") === "th")
      ? text : ` ${text}`;
  },
  sequenceSeparator(sharedGuard, implicit) { return implicit && !sharedGuard ? "; " : " จากนั้น"; },
  // A shared predicate applies to the whole selected list. Emit a
  // registered list boundary, not whitespace between independent directives.
  coordinatedAdviceSeparator(moreSiblings) { return moreSiblings ? ", " : " และ"; },
  affirmativeAlternativePrefix: "ให้",
  continuationText(text) { return text; }
};

for (const adapter of [EN_ADAPTER, TH_ADAPTER]) {
  registerNativeInstructionActionLocaleAdapter(adapter);
}

/** Realize the selected governed noun, including its own quantity, without
 * using that quantity as the amount of the prescription. */
export function governedSubstanceWording(arg: AdviceArgument, locale: string): string | undefined {
  const governor = localizeAdviceRelation(arg.relation, locale, "complement");
  if (!governor) return undefined;
  const name = localizedValue(arg.i18n, locale);
  const quantity = arg.quantity && translatedQuantity(arg.quantity, locale);
  const noun = quantity && name
    ? getInstructionActionLocaleAdapter(locale).materialQualifier?.compose(name, quantity, true) ?? arg.text
    : name ?? arg.text;
  return joinLocalizedTokens(locale, [governor, noun]);
}

/** A translated Coding labels its own display, never a separate direction. */
export function selectedInstructionTranslation(instruction: CanonicalAdditionalInstructionExpr, locale: string): string | undefined {
  const translation = localizedValue(instruction.i18n, locale);
  const prior = instruction.attachment === "administration" && !instruction.coding &&
    instruction.frames?.length === 1 ? instruction.frames[0] : undefined;
  const arg = prior?.args.length === 1 ? prior.args[0] : undefined;
  // A detached editor can replace only CodeableConcept.text. A translation
  // of the retained *previous* PP is not a translation of the replacement.
  if (translation && instruction.text && prior?.sourceText && prior.sourceText !== instruction.text && arg &&
      (arg.role === AdviceArgumentRole.Substance || arg.role === AdviceArgumentRole.Material) &&
      relationHasSemanticClass(arg.relation, "accompaniment") &&
      (translation === prior.sourceText || translation === governedSubstanceWording(arg, locale))) return instruction.text;
  return translation ??
    (!instruction.text?.trim() || instruction.text === instruction.coding?.display
      ? getPrimitiveTranslation(instruction.coding?._display, locale) : undefined);
}

/** Retain the available wording of a label-only supplied instruction. */
export function retainedInstructionWording(instruction: CanonicalAdditionalInstructionExpr): string | undefined {
  const labels = instruction.i18n;
  if (labels && !instruction.text?.trim() && !instruction.coding && !instruction.frames?.length) {
    for (const locale of Object.keys(labels)) {
      const text = labels[locale]?.trim();
      if (text) return text;
    }
  }
  return undefined;
}
