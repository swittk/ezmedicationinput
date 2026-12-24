import { getMedicationLexerLocalePack } from "./lexer/locale";
import { inferMedicationLocale } from "./locale-detection";
import adviceTerminologySource from "./advice-terminology.json";
import adviceRulesSource from "./advice-rules.json";
import relationTerminologySource from "./relation-terminology.json";
import { lexInput } from "./lexer/lex";
import type { LexToken } from "./lexer/token-types";
import { resolveBodySitePhrase } from "./body-site-grammar";
import {
  AdditionalInstructionDefinition,
  AdviceArgument,
  AdviceArgumentRole,
  AdviceForce,
  AdviceFrame,
  AdviceModality,
  AdvicePolarity,
  AdviceRelation,
  type CanonicalAdditionalInstructionExpr,
  EventTiming,
  FhirCoding,
  MedicationInstructionActionDefinition,
  RouteCode,
  TextRange
} from "./types";
import { normalizeLoosePhraseKey } from "./utils/text";
import { equalStructuredValues } from "./stable-structure";
import { resolveSymptomDefinition } from "./symptom-terminology";
import { getMedicationInstructionAction, medicationInstructionActionCodings, resolveMedicationInstructionAction } from "./instruction-action-terminology";
import { getMedicationInstructionConcept, isMedicationDosageFormConcept, medicationInstructionConceptCodings, resolveMedicationInstructionConcept } from "./instruction-concept-terminology";
import { composeLocalizedRecords, localizedValue } from "./localization";
import { getAdviceLocaleAdapter, matchAdviceSiteCoordination } from "./advice-locale-adapter";
import { instructionActionDefinitionForRealization, selectedInstructionActionObjectHead } from "./instruction-action-locale-adapter";
import { joinLocalizedTokens } from "./locale-realization";
import { ACTION_COORDINATION_CONNECTOR_I18N, ACTION_DIRECTIVE_PREFIXES, INSTRUCTION_NOMINAL_ARTICLES } from "./hpsg/lexical-classes";
import {
  ACTION_SEQUENCE_MARKERS,
  localizeAdviceRelation,
  resolveActionRelationSurface,
  resolveAdviceRelationSurface,
  relationHasSemanticClass
} from "./relation-terminology";

import { codingSystemWithSnomedDefault } from "./snomed";
import { adviceDefinitionSystem, type DeclaredMethodManner } from "./advice-coding";

/** Directed clinical Coding identity; presentation and Element annotations stay on their owner. */
export function preservesAdviceCoding(selected: FhirCoding | undefined, actual: FhirCoding | undefined): boolean {
  if (!selected) return true;
  if (!actual) return !selected.code && selected.system === undefined && selected._system === undefined && !selected.version;
  // A supplied unknown namespace constrains the actual Coding to that unresolved
  // state; it is not the unconstrained absence of a selected identity.
  const hasIdentity = Boolean(selected.code || selected.system !== undefined || selected._system !== undefined);
  const system = codingSystemWithSnomedDefault(selected);
  return (!selected.code || selected.code === actual.code) &&
    (!hasIdentity || system === codingSystemWithSnomedDefault(actual)) &&
    (!selected.version || selected.version === actual.version);
}

export function preservesAdviceCodings(
  selected: readonly FhirCoding[] | undefined,
  actual: readonly FhirCoding[] | undefined
): boolean {
  if (!selected?.length) return true;
  return Boolean(actual && selected.length <= actual.length &&
    selected.every((coding, index) => preservesAdviceCoding(coding, actual[index])));
}

export function preservesAdviceComponents(
  selected: readonly { role: string; text?: string; coding?: FhirCoding }[] | undefined,
  actual: readonly { role: string; text?: string; coding?: FhirCoding }[] | undefined
): boolean {
  if (!selected?.length) return true;
  return Boolean(actual && selected.length <= actual.length && selected.every((component, index) =>
    component.role === actual[index].role &&
    (component.text === undefined || component.text === actual[index].text) &&
    preservesAdviceCoding(component.coding, actual[index].coding)));
}

function preservesAdviceTranslations(
  selected: Record<string, string> | undefined,
  actual: Record<string, string> | undefined
): boolean {
  if (selected) for (const locale in selected) {
    if (selected[locale] !== actual?.[locale]) return false;
  }
  return true;
}

/** Text, source spans and retained Element annotations are not typed argument facts. */
export function hasAdviceArgumentFacts(argument: AdviceArgument): boolean {
  return Boolean(argument.conceptId !== undefined || argument.relation !== undefined || argument.relationAlternatives?.length ||
    argument.administrationTargetCount !== undefined || argument.quantity || argument.coding ||
    argument.codings?.length || argument.components?.length || argument.i18n || argument.sourceRelationCoding);
}

/** Several retained nominal heads form an internal compound, rather than one
 * complete operand before a separate opaque coordinate. */
export function hasMultipleAdviceArgumentHeads(argument: AdviceArgument): boolean {
  let head = false;
  for (const component of argument.components ?? []) {
    if (component.role !== "head") continue;
    if (head) return true;
    head = true;
  }
  return false;
}

export function preservesAdviceArgumentFacts(selected: AdviceArgument, actual: AdviceArgument): boolean {
  if (selected.role !== actual.role ||
      selected.relation !== undefined && selected.relation !== actual.relation ||
      selected.clockAlternatives !== undefined && !equalStructuredValues(selected.clockAlternatives, actual.clockAlternatives) ||
      selected.relationAlternatives !== undefined &&
        !equalStructuredValues(selected.relationAlternatives, actual.relationAlternatives) ||
      selected.conceptId !== undefined && selected.conceptId !== actual.conceptId ||
      selected.administrationTargetCount !== undefined &&
        selected.administrationTargetCount !== actual.administrationTargetCount ||
      !preservesAdviceCoding(selected.coding, actual.coding) ||
      !preservesAdviceCodings(selected.codings, actual.codings) ||
      !preservesAdviceCoding(selected.sourceRelationCoding, actual.sourceRelationCoding) ||
      !preservesAdviceComponents(selected.components, actual.components) ||
      !preservesAdviceTranslations(selected.i18n, actual.i18n)) return false;
  const quantity = selected.quantity;
  if (!quantity) return true;
  const candidate = actual.quantity;
  return Boolean(candidate &&
    (quantity.value === undefined || quantity.value === candidate.value) &&
    (quantity.unit === undefined || quantity.unit === candidate.unit) &&
    (quantity.comparator === undefined || quantity.comparator === candidate.comparator) &&
    (quantity.range?.low === undefined || quantity.range.low === candidate.range?.low) &&
    (quantity.range?.high === undefined || quantity.range.high === candidate.range?.high));
}

/** Argument roles are independent slots; the order within a role is retained. */
export function correspondingAdviceArguments(
  selected: readonly AdviceArgument[], actual: readonly AdviceArgument[],
  matches: (left: AdviceArgument, right: AdviceArgument) => boolean,
  complete = true
): boolean {
  if (complete && selected.length !== actual.length) return false;
  for (let index = 0; index < selected.length; index++) {
    const expected = selected[index];
    let ordinal = 0;
    for (let prior = 0; prior < index; prior++) if (selected[prior].role === expected.role) ordinal++;
    let found: AdviceArgument | undefined;
    for (const candidate of actual) {
      if (candidate.role !== expected.role) continue;
      if (ordinal-- === 0) { found = candidate; break; }
    }
    if (!found || !matches(expected, found)) return false;
  }
  return true;
}

/**
 * Preserve selected typed facts while a caller licenses the same occurrence/head.
 * Source/value correspondence and provisional opaque valence remain caller-owned.
 */
export function preservesAdviceFrameFacts(selected: AdviceFrame, actual: AdviceFrame): boolean {
  const predicate = selected.predicate;
  const candidate = actual.predicate;
  if ((selected.polarity ?? AdvicePolarity.Affirm) !== (actual.polarity ?? AdvicePolarity.Affirm) ||
      selected.force !== actual.force &&
        !(selected.force === AdviceForce.Instruction && actual.force === AdviceForce.Sequence) ||
      selected.modality !== undefined && selected.modality !== actual.modality ||
      selected.relation !== undefined && selected.relation !== actual.relation ||
      selected.polaritySource !== undefined && selected.polaritySource !== actual.polaritySource ||
      predicate.semanticClass !== undefined && predicate.semanticClass !== candidate.semanticClass ||
      predicate.display !== undefined && predicate.display !== candidate.display ||
      predicate.realizer !== undefined && predicate.realizer !== candidate.realizer ||
      predicate.realizerConfig !== undefined && !equalStructuredValues(predicate.realizerConfig, candidate.realizerConfig) ||
      !preservesAdviceTranslations(predicate.i18n, candidate.i18n) ||
      !preservesAdviceCodings(predicate.codings, candidate.codings) ||
      !preservesAdviceComponents(predicate.semanticComponents, candidate.semanticComponents) ||
      !preservesAdviceCoding(selected.coding, actual.coding) ||
      !preservesAdviceCoding(selected.sourceRelationCoding, actual.sourceRelationCoding)) return false;
  for (let index = 0; index < selected.args.length; index += 1) {
    const argument = selected.args[index];
    if (!hasAdviceArgumentFacts(argument)) continue;
    let ordinal = 0;
    for (let prior = 0; prior < index; prior += 1) {
      if (selected.args[prior].role === argument.role) ordinal += 1;
    }
    let matched = false;
    for (const value of actual.args) {
      if (value.role !== argument.role) continue;
      if (ordinal-- !== 0) continue;
      matched = preservesAdviceArgumentFacts(argument, value);
      break;
    }
    if (!matched) return false;
  }
  return true;
}

interface AdviceLexemeEntry {
  surface: string;
  lemma: string;
  partOfSpeech: string;
  semanticClass?: string;
  parserProfile?: string;
  parserRelation?: string;
  realizerProfile?: string;
  i18n?: Record<string, string>;
}

interface AdviceConceptEntry {
  surface: string;
  lemma: string;
  semanticClass: string;
  conceptId: string;
  implicitRelation?: string;
  i18n?: Record<string, string>;
}

interface AdviceGrammarSource {
  leadingNoiseWords: string[];
  administrationPredicates: string[];
  verbConnectorWords: string[];
  simpleTimeWords: string[];
  durationUnitWords: string[];
  negationPrefixes: Array<{ parts: string[]; modality?: string }>;
  warningPredicateSemanticClasses: string[];
  warningModalities: string[];
  cautionModalities: string[];
  semanticClassRoles: Record<string, string>;
  negativeNominalLeads: string[];
  ellipticalEffectSemanticClasses: string[];
  styleSemanticClasses: string[];
  embeddedAvoidanceTriggerConceptIds: string[];
}

interface AdviceTerminologySource {
  lexemes: AdviceLexemeEntry[];
  concepts: AdviceConceptEntry[];
  grammar: AdviceGrammarSource;
}

interface AdviceFrameTemplateArgument extends AdviceArgument {
  normalized: string;
}

interface AdviceFrameTemplate {
  force: AdviceForce;
  polarity?: AdvicePolarity;
  modality?: AdviceModality;
  predicate: AdviceFrame["predicate"];
  relation?: AdviceRelation;
  sourceRelationCoding?: FhirCoding;
  args: AdviceFrameTemplateArgument[];
}

interface AdviceDefinitionSource {
  system?: string;
  code: string;
  display: string;
  text: string;
  thai: string;
  thaiVerbSuffix?: string;
}

interface AdviceFrameTemplateArgumentSource {
  role: string;
  text: string;
  conceptId?: string;
}

interface AdviceFrameTemplateSource {
  force: string;
  polarity?: string;
  modality?: string;
  predicate: {
    lemma: string;
    semanticClass?: string;
  };
  relation?: string;
  args: AdviceFrameTemplateArgumentSource[];
}

interface AdviceArgConceptMatcher {
  conceptIds: string[];
  role?: AdviceArgumentRole;
  /** Relationship of this particular argument, independent of head relation. */
  relations?: AdviceRelation[];
}

interface AdviceFrameMatcher {
  predicateLemmas?: string[];
  predicateSemanticClasses?: string[];
  /** null requires no selected relation; omitted accepts either. */
  relations?: AdviceRelation[] | null;
  force?: AdviceForce;
  polarity?: AdvicePolarity;
  /** A list accepts those modalities; null requires an unmodal frame; omission accepts either. */
  modality?: AdviceModality | AdviceModality[] | null;
  argConcepts?: AdviceArgConceptMatcher[];
  argLiterals?: { roles: AdviceArgumentRole[]; value: string }[];
}

interface AdviceFrameMatcherSource {
  predicateLemmas?: string[];
  predicateSemanticClasses?: string[];
  relations?: string[] | null;
  force?: string;
  polarity?: string;
  modality?: string | string[] | null;
  argConcepts?: AdviceArgConceptMatcherSource[];
  argLiterals?: { roles: string[]; value: string }[];
}

interface AdviceArgConceptMatcherSource {
  conceptIds: string[];
  role?: string;
  relations?: string[];
}

interface AdviceMatcherAllOf {
  allOf: AdviceMatcher[];
  /** Conjuncts must refer to the same administered material, not unrelated drugs. */
  sharedReferent?: boolean;
}

interface AdviceMatcherAnyOf {
  anyOf: AdviceMatcher[];
}

interface AdviceMatcherNot {
  not: AdviceMatcher;
}

interface AdviceMatcherFrame {
  frame: AdviceFrameMatcher;
}

interface AdviceMatcherArgConcept {
  argConcept: AdviceArgConceptMatcher;
}

interface AdviceMatcherNormalizedText {
  normalizedTexts: string[];
}

type AdviceMatcher =
  | AdviceMatcherAllOf
  | AdviceMatcherAnyOf
  | AdviceMatcherNot
  | AdviceMatcherFrame
  | AdviceMatcherArgConcept
  | AdviceMatcherNormalizedText;

interface AdviceMatcherAllOfSource {
  allOf: AdviceMatcherSource[];
  sharedReferent?: boolean;
}

interface AdviceMatcherAnyOfSource {
  anyOf: AdviceMatcherSource[];
}

interface AdviceMatcherNotSource {
  not: AdviceMatcherSource;
}

interface AdviceMatcherFrameSource {
  frame: AdviceFrameMatcherSource;
}

interface AdviceMatcherArgConceptSource {
  argConcept: AdviceArgConceptMatcherSource;
}

interface AdviceMatcherNormalizedTextSource {
  normalizedTexts: string[];
}

type AdviceMatcherSource =
  | { methodManner: DeclaredMethodManner }
  | AdviceMatcherAllOfSource
  | AdviceMatcherAnyOfSource
  | AdviceMatcherNotSource
  | AdviceMatcherFrameSource
  | AdviceMatcherArgConceptSource
  | AdviceMatcherNormalizedTextSource;

/** A grammatical relation choice over one selected nominal, independent of its wording. */
export interface SelectedAdviceRelationAlternative {
  relations: readonly AdviceRelation[];
  argument: AdviceArgument;
  event: EventTiming;
  predicateSemanticClass: string;
  polarity: AdvicePolarity;
  modality?: AdviceModality;
}

interface AdviceRelationAlternativeMatcherSource {
  neutralWording?: { text: string; thai: string };
  relations: string[];
  argument: AdviceArgConceptMatcherSource;
  eventTimings: string[];
  predicateSemanticClasses: string[];
  polarity: string;
  /** A coded affirmative instruction must not erase an authored modal. */
  modality?: null;
}

interface AdviceRelationAlternativeMatcher {
  relations: AdviceRelation[];
  argument: AdviceArgConceptMatcher;
  eventTimings: EventTiming[];
  predicateSemanticClasses: string[];
  polarity: AdvicePolarity;
  modality?: null;
}

interface AdviceCodingRuleSource {
  wordingIncludesPredicate?: boolean;
  id: string;
  definition: AdviceDefinitionSource;
  frames: AdviceFrameTemplateSource[];
  matcher: AdviceMatcherSource;
  relationAlternative?: AdviceRelationAlternativeMatcherSource;
}

interface AdviceCodingRule {
  wordingIncludesPredicate?: boolean;
  id: string;
  definition: AdditionalInstructionDefinition;
  relationAlternativeWording?: Pick<AdditionalInstructionDefinition, "text" | "i18n">;
  frames: AdviceFrameTemplate[];
  matcher: AdviceMatcher;
  relationAlternative?: AdviceRelationAlternativeMatcher;
}

interface AdviceRulesSource {
  rules: AdviceCodingRuleSource[];
}

export interface ParsedAdditionalInstruction {
  attachment?: CanonicalAdditionalInstructionExpr["attachment"];
  text?: string;
  i18n?: Record<string, string>;
  coding?: FhirCoding & { i18n?: Record<string, string> };
  frames: AdviceFrame[];
}

export interface AdviceParseContext {
  defaultPredicate: string;
  defaultForce?: AdviceForce;
  allowFreeTextFallback?: boolean;
}

interface AdviceSegment {
  text: string;
  range: TextRange;
}

interface AdviceClausePrefix {
  cursor: number;
  polarity?: AdvicePolarity;
  modality?: AdviceModality;
}

const ADVICE_TERMINOLOGY: AdviceTerminologySource = adviceTerminologySource;
const ADVICE_RULES: AdviceRulesSource = adviceRulesSource;

const DEFAULT_INSTRUCTION_CONTEXT: AdviceParseContext = {
  defaultPredicate: "take",
  defaultForce: AdviceForce.Instruction,
  allowFreeTextFallback: false
};

const LEADING_NOISE_WORDS = new Set(ADVICE_TERMINOLOGY.grammar.leadingNoiseWords);
const ADMINISTRATION_PREDICATES = new Set(ADVICE_TERMINOLOGY.grammar.administrationPredicates);
const VERB_CONNECTOR_WORDS = new Set(ADVICE_TERMINOLOGY.grammar.verbConnectorWords);
const SIMPLE_TIME_WORDS = new Set(ADVICE_TERMINOLOGY.grammar.simpleTimeWords);
const DURATION_UNIT_WORDS = new Set(ADVICE_TERMINOLOGY.grammar.durationUnitWords);
const WARNING_PREDICATE_SEMANTIC_CLASSES = new Set(
  ADVICE_TERMINOLOGY.grammar.warningPredicateSemanticClasses
);
const WARNING_MODALITIES = new Set(ADVICE_TERMINOLOGY.grammar.warningModalities);
const CAUTION_MODALITIES = new Set(ADVICE_TERMINOLOGY.grammar.cautionModalities);
const SEMANTIC_CLASS_ROLES = ADVICE_TERMINOLOGY.grammar.semanticClassRoles;
const SEQUENCE_MARKERS = ACTION_SEQUENCE_MARKERS;
const NEGATIVE_NOMINAL_LEADS = new Set(ADVICE_TERMINOLOGY.grammar.negativeNominalLeads);
const ELLIPTICAL_EFFECT_SEMANTIC_CLASSES = new Set(
  ADVICE_TERMINOLOGY.grammar.ellipticalEffectSemanticClasses
);
const STYLE_SEMANTIC_CLASSES = new Set(ADVICE_TERMINOLOGY.grammar.styleSemanticClasses);
const EMBEDDED_AVOIDANCE_TRIGGER_CONCEPT_IDS = new Set(
  ADVICE_TERMINOLOGY.grammar.embeddedAvoidanceTriggerConceptIds
);

const LEXEMES_BY_SURFACE: Record<string, AdviceLexemeEntry[]> = Object.create(null);
const CONCEPTS_BY_SURFACE: Record<string, AdviceConceptEntry[]> = Object.create(null);
const CONCEPT_KEYS_BY_ID: Record<string, string[]> = Object.create(null);
type CompoundAdviceNominal = { parts: string[]; surface: string };
const COMPOUND_CONCEPTS_BY_LAST_WORD: Record<string, CompoundAdviceNominal[]> = Object.create(null);
const COMPOUND_CONCEPTS_BY_FIRST_WORD: Record<string, CompoundAdviceNominal[]> = Object.create(null);
const LEXEME_LIST: AdviceLexemeEntry[] = [];
const STYLE_LEXEMES_BY_FIRST_WORD: Record<string, CompoundAdviceNominal[]> = Object.create(null);
const CONCEPT_LIST: AdviceConceptEntry[] = [];
let MAX_LEXEME_WORDS = 1;
let MAX_CONCEPT_WORDS = 1;

function normalizeAdditionalInstructionKey(value: string): string {
  let prepared = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    const previous = index > 0 ? value[index - 1] : "";
    const next = index + 1 < value.length ? value[index + 1] : "";
    if (char === "." && /\d/.test(previous) && /\d/.test(next)) {
      prepared += "decimalpoint";
      continue;
    }
    prepared += char;
  }
  return normalizeLoosePhraseKey(prepared).replace(/decimalpoint/g, ".");
}

function countWords(value: string): number {
  if (!value) {
    return 0;
  }
  let count = 0;
  let inWord = false;
  for (const char of value) {
    if (char === " ") {
      if (inWord) {
        count += 1;
        inWord = false;
      }
      continue;
    }
    inWord = true;
  }
  if (inWord) {
    count += 1;
  }
  return count;
}

function pushLexeme(surfaceKey: string, entry: AdviceLexemeEntry): void {
  const bucket = LEXEMES_BY_SURFACE[surfaceKey];
  if (bucket) {
    bucket.push(entry);
    return;
  }
  LEXEMES_BY_SURFACE[surfaceKey] = [entry];
}

function pushConcept(surfaceKey: string, entry: AdviceConceptEntry): void {
  const bucket = CONCEPTS_BY_SURFACE[surfaceKey];
  if (bucket) {
    bucket.push(entry);
    return;
  }
  CONCEPTS_BY_SURFACE[surfaceKey] = [entry];
}

function pushConceptKeyById(conceptId: string, surfaceKey: string): void {
  const bucket = CONCEPT_KEYS_BY_ID[conceptId];
  if (bucket) {
    bucket.push(surfaceKey);
    return;
  }
  CONCEPT_KEYS_BY_ID[conceptId] = [surfaceKey];
}

for (const entry of ADVICE_TERMINOLOGY.lexemes) {
  const surfaceKey = normalizeAdditionalInstructionKey(entry.surface);
  if (!surfaceKey) {
    continue;
  }
  LEXEME_LIST.push(entry);
  if (STYLE_SEMANTIC_CLASSES.has(entry.semanticClass ?? "")) {
    const parts = surfaceKey.split(" ");
    (STYLE_LEXEMES_BY_FIRST_WORD[parts[0]] ??= []).push({ parts, surface: surfaceKey });
  }
  pushLexeme(surfaceKey, entry);
  const wordCount = countWords(surfaceKey);
  if (wordCount > MAX_LEXEME_WORDS) {
    MAX_LEXEME_WORDS = wordCount;
  }
}

for (const entry of ADVICE_TERMINOLOGY.concepts) {
  const surfaceKey = normalizeAdditionalInstructionKey(entry.surface);
  if (!surfaceKey) {
    continue;
  }
  CONCEPT_LIST.push(entry);
  pushConcept(surfaceKey, entry);
  pushConceptKeyById(entry.conceptId, surfaceKey);
  const wordCount = countWords(surfaceKey);
  if (wordCount > MAX_CONCEPT_WORDS) {
    MAX_CONCEPT_WORDS = wordCount;
  }
  if (wordCount > 1) {
    const parts = surfaceKey.split(" ");
    const nominal = { parts, surface: surfaceKey };
    (COMPOUND_CONCEPTS_BY_LAST_WORD[parts[parts.length - 1]] ??= []).push(nominal);
    (COMPOUND_CONCEPTS_BY_FIRST_WORD[parts[0]] ??= []).push(nominal);
  }
}
for (const index of [COMPOUND_CONCEPTS_BY_LAST_WORD, COMPOUND_CONCEPTS_BY_FIRST_WORD, STYLE_LEXEMES_BY_FIRST_WORD]) {
  for (const word of Object.keys(index)) index[word].sort((left, right) => right.parts.length - left.parts.length);
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function cleanFreeText(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end) {
    const char = value[start];
    if (/\s/.test(char) || char === "," || char === ";" || char === ":" || char === "-" || char === ".") {
      start += 1;
      continue;
    }
    break;
  }
  while (end > start) {
    const char = value[end - 1];
    if (/\s/.test(char) || char === "," || char === ";" || char === ":" || char === "-" || char === ".") {
      end -= 1;
      continue;
    }
    break;
  }
  return collapseWhitespace(value.slice(start, end));
}

function enumValue<T>(record: object, value: string | undefined): T | undefined {
  if (!value) return undefined;
  const values = record as Record<string, unknown>;
  for (const key of Object.keys(values)) {
    if (values[key] === value) return values[key] as T;
  }
  return undefined;
}

function requiredEnumValue<T>(record: object, value: string, label: string): T {
  const parsed = enumValue<T>(record, value);
  if (parsed !== undefined) return parsed;
  throw new Error(`Unsupported ${label}: ${value}`);
}

function createDefinitionFromSource(source: AdviceDefinitionSource): AdditionalInstructionDefinition {
  const system = adviceDefinitionSystem(source.system);
  return {
    coding: {
      system,
      code: source.code,
      display: source.display
    },
    text: source.text,
    i18n: { th: source.thai },
    verbSuffixI18n: source.thaiVerbSuffix ? { th: source.thaiVerbSuffix } : undefined
  };
}

function mapAdviceForce(value: string): AdviceForce {
  return requiredEnumValue<AdviceForce>(AdviceForce, value, "advice force");
}

function mapAdvicePolarity(value: string | undefined): AdvicePolarity | undefined {
  if (!value) return undefined;
  return requiredEnumValue<AdvicePolarity>(AdvicePolarity, value, "advice polarity");
}

function mapAdviceRelation(value: string | undefined): AdviceRelation | undefined {
  if (!value) return undefined;
  return requiredEnumValue<AdviceRelation>(AdviceRelation, value, "advice relation");
}

function mapAdviceArgumentRole(value: string): AdviceArgumentRole {
  return requiredEnumValue<AdviceArgumentRole>(AdviceArgumentRole, value, "advice argument role");
}

/** Match the registered wire identity while compiling immutable wording templates. */
function adviceTemplateRelationCoding(relation: AdviceRelation | undefined): FhirCoding | undefined {
  return relation
    ? (relationTerminologySource.adviceRelations as Array<{ relation: string; coding?: FhirCoding }>)
      .find(entry => entry.relation === relation)?.coding
    : undefined;
}

function buildAdviceFrameTemplateArgument(
  source: AdviceFrameTemplateArgumentSource, relation?: AdviceRelation
): AdviceFrameTemplateArgument {
  const role = mapAdviceArgumentRole(source.role);
  const concept = source.conceptId && getMedicationInstructionConcept(source.conceptId);
  const normalized = normalizeAdditionalInstructionKey(source.text);
  const nominal = !concept && source.conceptId ? findExactConcept(normalized) : undefined;
  const codings = concept ? medicationInstructionConceptCodings(concept) : undefined;
  const selectedRelation = role === AdviceArgumentRole.Free || role === AdviceArgumentRole.Condition ||
    role === AdviceArgumentRole.Substance && relationHasSemanticClass(relation, "accompaniment") ? relation : undefined;
  // Fixed rule facts serve the existing representation proof. Materialization
  // selects the original fields and does not copy this private enrichment.
  return {
    role,
    text: source.text,
    normalized,
    conceptId: source.conceptId,
    relation: selectedRelation,
    sourceRelationCoding: adviceTemplateRelationCoding(selectedRelation),
    coding: codings?.[0], codings,
    components: concept ? concept.components : undefined,
    i18n: concept ? { en: concept.display, ...concept.i18n } :
      nominal && nominal.conceptId === source.conceptId ? nominal.i18n : undefined
  };
}

function buildAdviceFrameTemplate(source: AdviceFrameTemplateSource): AdviceFrameTemplate {
  const definition = getMedicationInstructionAction(source.predicate.lemma);
  const relation = mapAdviceRelation(source.relation);
  const args: AdviceFrameTemplateArgument[] = [];
  for (const arg of source.args) {
    args.push(buildAdviceFrameTemplateArgument(arg, relation));
  }
  return {
    force: mapAdviceForce(source.force),
    polarity: mapAdvicePolarity(source.polarity),
    modality: source.modality ? requiredEnumValue<AdviceModality>(AdviceModality, source.modality, "advice modality") : undefined,
    predicate: {
      lemma: source.predicate.lemma,
      semanticClass: source.predicate.semanticClass,
      display: definition?.display,
      realizer: definition?.realizer,
      realizerConfig: definition?.realizerConfig,
      codings: definition && medicationInstructionActionCodings(definition),
      i18n: definition?.i18n
    },
    relation,
    sourceRelationCoding: adviceTemplateRelationCoding(relation),
    args
  };
}

function buildAdviceArgConceptMatcher(source: AdviceArgConceptMatcherSource): AdviceArgConceptMatcher {
  const relations = (source.relations ?? [])
    .map(mapAdviceRelation)
    .filter((relation): relation is AdviceRelation => Boolean(relation));
  return {
    conceptIds: source.conceptIds.slice(),
    role: source.role ? mapAdviceArgumentRole(source.role) : undefined,
    relations: relations.length ? relations : undefined
  };
}

function buildAdviceRelationAlternativeMatcher(
  source: AdviceRelationAlternativeMatcherSource
): AdviceRelationAlternativeMatcher {
  return {
    relations: source.relations.map(value =>
      requiredEnumValue<AdviceRelation>(AdviceRelation, value, "advice relation")),
    argument: buildAdviceArgConceptMatcher(source.argument),
    eventTimings: source.eventTimings.map(value =>
      requiredEnumValue<EventTiming>(EventTiming, value, "event timing")),
    predicateSemanticClasses: source.predicateSemanticClasses.slice(),
    polarity: requiredEnumValue<AdvicePolarity>(AdvicePolarity, source.polarity, "advice polarity"),
    modality: source.modality
  };
}

function buildAdviceFrameMatcher(source: AdviceFrameMatcherSource): AdviceFrameMatcher {
  const argConcepts: AdviceArgConceptMatcher[] = [];
  if (source.argConcepts) {
    for (const argConcept of source.argConcepts) {
      argConcepts.push(buildAdviceArgConceptMatcher(argConcept));
    }
  }
  const relations: AdviceRelation[] = [];
  if (source.relations) {
    for (const relation of source.relations) {
      const mapped = mapAdviceRelation(relation);
      if (mapped) {
        relations.push(mapped);
      }
    }
  }
  return {
    predicateLemmas: source.predicateLemmas ? source.predicateLemmas.slice() : undefined,
    predicateSemanticClasses: source.predicateSemanticClasses
      ? source.predicateSemanticClasses.slice()
      : undefined,
    relations: source.relations === null ? null : relations.length ? relations : undefined,
    force: source.force ? mapAdviceForce(source.force) : undefined,
    polarity: mapAdvicePolarity(source.polarity),
    modality: source.modality === null ? null
      : Array.isArray(source.modality)
        ? source.modality.map(value => requiredEnumValue<AdviceModality>(AdviceModality, value, "advice modality"))
        : source.modality ? requiredEnumValue<AdviceModality>(AdviceModality, source.modality, "advice modality") : undefined,
    argConcepts: argConcepts.length ? argConcepts : undefined,
    argLiterals: source.argLiterals?.map(argument => ({ roles: argument.roles.map(mapAdviceArgumentRole), value: argument.value }))
  };
}

function buildAdviceMatcher(source: AdviceMatcherSource): AdviceMatcher {
  if ("methodManner" in source) {
    const m = source.methodManner;
    return { anyOf: [AdviceArgumentRole.Manner, AdviceArgumentRole.Free].map(role => ({ frame: {
      predicateSemanticClasses: m.predicateSemanticClasses, argConcepts: [{ role, conceptIds: [m.concept] }]
    } })) };
  }
  if ("allOf" in source) {
    const allOf: AdviceMatcher[] = [];
    for (const item of source.allOf) {
      allOf.push(buildAdviceMatcher(item));
    }
    return { allOf, sharedReferent: source.sharedReferent === true };
  }
  if ("anyOf" in source) {
    const anyOf: AdviceMatcher[] = [];
    for (const item of source.anyOf) {
      anyOf.push(buildAdviceMatcher(item));
    }
    return { anyOf };
  }
  if ("not" in source) {
    return { not: buildAdviceMatcher(source.not) };
  }
  if ("frame" in source) {
    return { frame: buildAdviceFrameMatcher(source.frame) };
  }
  if ("argConcept" in source) {
    return { argConcept: buildAdviceArgConceptMatcher(source.argConcept) };
  }
  const normalizedTexts: string[] = [];
  for (const value of source.normalizedTexts) {
    const normalized = normalizeAdditionalInstructionKey(value);
    if (normalized) {
      normalizedTexts.push(normalized);
    }
  }
  return { normalizedTexts };
}

function buildAdviceCodingRule(source: AdviceCodingRuleSource): AdviceCodingRule {
  const frames: AdviceFrameTemplate[] = [];
  for (const frame of source.frames) {
    frames.push(buildAdviceFrameTemplate(frame));
  }
  let matcher = buildAdviceMatcher(source.matcher);
  const thaiVerbSuffix = source.definition.thaiVerbSuffix?.trim();
  if (thaiVerbSuffix) {
    const normalized = normalizeAdditionalInstructionKey(thaiVerbSuffix);
    if (normalized) matcher = { anyOf: [matcher, { normalizedTexts: [normalized] }] };
  }
  const rule: AdviceCodingRule = {
    id: source.id,
    wordingIncludesPredicate: source.wordingIncludesPredicate,
    definition: createDefinitionFromSource(source.definition),
    frames,
    matcher,
    relationAlternative: source.relationAlternative
      ? buildAdviceRelationAlternativeMatcher(source.relationAlternative) : undefined
  };
  const neutralWording = source.relationAlternative?.neutralWording;
  if (neutralWording) rule.relationAlternativeWording = {
    text: neutralWording.text, i18n: { th: neutralWording.thai }
  };
  return rule;
}

const ADDITIONAL_INSTRUCTION_RULES: AdviceCodingRule[] = [];
const REGISTERED_ADVICE_BY_CODING = new Map<string, Map<string, AdviceCodingRule>>();
const REGISTERED_ADVICE_BY_TEXT = new Map<string, AdviceCodingRule>();
// A literal inside an ALL branch need not by itself be registered wording.
const POSITIVE_ADVICE_WORDING = new Set<string>();
const RELATION_ALTERNATIVE_ADVICE_BY_CONCEPT = new Map<string, AdviceCodingRule[]>();

function registerAdviceTexts(rule: AdviceCodingRule, matcher: AdviceMatcher): void {
  if ("normalizedTexts" in matcher) {
    for (const text of matcher.normalizedTexts) {
      POSITIVE_ADVICE_WORDING.add(text);
      if (!REGISTERED_ADVICE_BY_TEXT.has(text) && matchesAdviceMatcher([], text, rule.matcher))
        REGISTERED_ADVICE_BY_TEXT.set(text, rule);
    }
  } else if ("anyOf" in matcher || "allOf" in matcher) {
    for (const child of "anyOf" in matcher ? matcher.anyOf : matcher.allOf) registerAdviceTexts(rule, child);
  }
}

for (const sourceRule of ADVICE_RULES.rules) {
  const rule = buildAdviceCodingRule(sourceRule);
  ADDITIONAL_INSTRUCTION_RULES.push(rule);
  const coding = rule.definition.coding;
  if (coding?.system !== undefined && coding.code !== undefined) {
    let byCode = REGISTERED_ADVICE_BY_CODING.get(coding.system);
    if (!byCode) REGISTERED_ADVICE_BY_CODING.set(coding.system, byCode = new Map());
    if (!byCode.has(coding.code)) byCode.set(coding.code, rule);
  }
  registerAdviceTexts(rule, rule.matcher);
  for (const conceptId of rule.relationAlternative?.argument.conceptIds ?? []) {
    const rules = RELATION_ALTERNATIVE_ADVICE_BY_CONCEPT.get(conceptId);
    if (rules) rules.push(rule);
    else RELATION_ALTERNATIVE_ADVICE_BY_CONCEPT.set(conceptId, [rule]);
  }
}

// A successful matcher must see at least one of these predicate lemmas.
// An unrestricted branch keeps its rule available for every composed program.
function requiredAdviceLemmas(matcher: AdviceMatcher, hasFrames = true): readonly string[] | undefined {
  if (!hasFrames && ("frame" in matcher || "argConcept" in matcher)) return [];
  if ("frame" in matcher) return matcher.frame.predicateLemmas;
  if ("normalizedTexts" in matcher) return matcher.normalizedTexts.indexOf("") >= 0 ? undefined : [];
  if ("allOf" in matcher) {
    let required: readonly string[] | undefined;
    for (const child of matcher.allOf) {
      const keys = requiredAdviceLemmas(child, hasFrames);
      if (keys && (!required || keys.length < required.length)) required = keys;
    }
    return required;
  }
  if ("anyOf" in matcher) {
    const keys = new Set<string>();
    for (const child of matcher.anyOf) {
      const branch = requiredAdviceLemmas(child, hasFrames);
      if (!branch) return undefined;
      for (const key of branch) keys.add(key);
    }
    return [...keys];
  }
  return undefined;
}

// Absent a positive literal, a matcher must be supported by an actual
// frame or by an unrestricted branch. A bare lexical nominal has no frame
// witnesses. Retain negative and unrestricted rules in declaration order.
const FRAME_ADVICE_RULES = ADDITIONAL_INSTRUCTION_RULES.filter(rule =>
  requiredAdviceLemmas(rule.matcher)?.length !== 0);
const UNBOUND_ADVICE_RULES = FRAME_ADVICE_RULES.filter(rule =>
  requiredAdviceLemmas(rule.matcher, false)?.length !== 0);

interface ComposedAdviceRuleGroup {
  rules: AdviceCodingRule[];
  byLemma: Map<string, number>;
  fallback: number;
  supportLemmas: Map<string, number>;
  supportConcepts: Map<string, number>;
  unrestrictedSupport: number;
}

/** A successful positive frame contributes an occurrence. A negated
 * guard or a text match contributes none. For each possible witness
 * record one mandatory lexical feature, or leave the rule unrestricted.
 * Union both conjunctions and alternatives: any positive branch can
 * supply a witness, including two occurrences of the same predicate. */
function indexAdviceSupport(group: ComposedAdviceRuleGroup, matcher: AdviceMatcher, bit: number): void {
  if ("allOf" in matcher || "anyOf" in matcher) {
    for (const item of "allOf" in matcher ? matcher.allOf : matcher.anyOf) indexAdviceSupport(group, item, bit);
    return;
  }
  if (!("frame" in matcher || "argConcept" in matcher)) return;
  const concepts = "argConcept" in matcher ? matcher.argConcept.conceptIds : matcher.frame.argConcepts?.[0]?.conceptIds;
  const keys = concepts ?? ("frame" in matcher ? matcher.frame.predicateLemmas : undefined);
  if (!keys?.length) { group.unrestrictedSupport |= bit; return; }
  const index = concepts ? group.supportConcepts : group.supportLemmas;
  for (const key of keys) index.set(key, (index.get(key) ?? 0) | bit);
}

function compileComposedAdviceRules(rules: readonly AdviceCodingRule[]): ComposedAdviceRuleGroup[] {
  const groups: ComposedAdviceRuleGroup[] = [];
  for (const rule of rules) {
    if (!adviceMatcherRequiresComposedFrames(rule.matcher)) continue;
    let group = groups[groups.length - 1];
    if (!group || group.rules.length === 32) {
      group = { rules: [], byLemma: new Map(), fallback: 0,
        supportLemmas: new Map(), supportConcepts: new Map(), unrestrictedSupport: 0 };
      groups.push(group);
    }
    const bit = 1 << group.rules.length;
    group.rules.push(rule);
    indexAdviceSupport(group, rule.matcher, bit);
    const keys = requiredAdviceLemmas(rule.matcher);
    if (!keys) group.fallback |= bit;
    else for (const key of keys) group.byLemma.set(key, (group.byLemma.get(key) ?? 0) | bit);
  }
  return groups;
}

const COMPOSED_ADVICE_GROUPS = compileComposedAdviceRules(ADDITIONAL_INSTRUCTION_RULES);

function frameHasArgConcept(frame: AdviceFrame, matcher: AdviceArgConceptMatcher): boolean {
  for (const arg of frame.args) {
    if (matcher.role && arg.role !== matcher.role) {
      continue;
    }
    if (matcher.relations?.length && (
      !arg.relation || matcher.relations.indexOf(arg.relation) < 0
    )) continue;
    for (const conceptId of matcher.conceptIds) {
      if (arg.conceptId === conceptId) {
        return true;
      }
    }
  }
  return false;
}

function frameMatches(frame: AdviceFrame, matcher: AdviceFrameMatcher): boolean {
  if (matcher.force && frame.force !== matcher.force) {
    return false;
  }
  if (matcher.polarity && (
    matcher.polarity === AdvicePolarity.Affirm
      ? frame.polarity === AdvicePolarity.Negate
      : frame.polarity !== matcher.polarity
  )) {
    return false;
  }
  if (matcher.modality !== undefined && (Array.isArray(matcher.modality)
    ? frame.modality === undefined || matcher.modality.indexOf(frame.modality) < 0
    : frame.modality !== (matcher.modality ?? undefined))) return false;
  for (const literal of matcher.argLiterals ?? []) {
    if (!frame.args.some(argument => literal.roles.indexOf(argument.role) >= 0 &&
        (argument.normalized ?? normalizeAdditionalInstructionKey(argument.text)) === literal.value)) return false;
  }
  if (matcher.relations === null && (frame.relation || frame.args.some(argument => argument.relation))) return false;
  if (matcher.relations) {
    let relationMatched = false;
    for (const relation of matcher.relations) {
      if (frame.relation === relation) {
        relationMatched = true;
        break;
      }
    }
    if (!relationMatched) {
      return false;
    }
  }
  if (matcher.predicateLemmas) {
    let predicateMatched = false;
    for (const lemma of matcher.predicateLemmas) {
      if (frame.predicate.lemma === lemma) {
        predicateMatched = true;
        break;
      }
    }
    if (!predicateMatched) {
      return false;
    }
  }
  if (matcher.predicateSemanticClasses) {
    let semanticClassMatched = false;
    for (const semanticClass of matcher.predicateSemanticClasses) {
      if (frame.predicate.semanticClass === semanticClass) {
        semanticClassMatched = true;
        break;
      }
    }
    if (!semanticClassMatched) {
      return false;
    }
  }
  if (matcher.argConcepts) {
    for (const argConcept of matcher.argConcepts) {
      if (!frameHasArgConcept(frame, argConcept)) {
        return false;
      }
    }
  }
  // A duration scopes the instruction; a rule must declare that argument
  // before its unqualified code can represent the complete frame.
  if (frame.args.some(argument => argument.role === AdviceArgumentRole.Duration) &&
      !matcher.argConcepts?.some(argument => argument.role === AdviceArgumentRole.Duration) &&
      !matcher.argLiterals?.some(argument => argument.roles.indexOf(AdviceArgumentRole.Duration) >= 0)) return false;
  return true;
}

/**
 * Compare the material arguments selected by two composed predicates.
 * Merely seeing a positive and a negative verb in the same SIG is not
 * sufficient evidence that they refer to the same medication.
 */
export function materialReferent(frame: AdviceFrame): AdviceArgument | undefined {
  return frame.args.find((arg) =>
    // The parser may attach "with water" to the frame's relation rather
    // than the substance argument. Neither form makes that water the drug.
    !relationHasSemanticClass(arg.relation, "accompaniment") &&
    !(arg.role === AdviceArgumentRole.Substance &&
      relationHasSemanticClass(frame.relation, "accompaniment")) &&
    [
      AdviceArgumentRole.Object, AdviceArgumentRole.Theme,
      AdviceArgumentRole.Material, AdviceArgumentRole.Substance, AdviceArgumentRole.Site
    ].indexOf(arg.role) >= 0
  );
}

function referentIdentity(argument: AdviceArgument): string {
  const text = normalizeLoosePhraseKey(argument.text || argument.normalized || "");
  // Remove only non-contrasting articles. Distinct ordinals and other/another
  // remain part of the identity: a first capsule is not a second tablet.
  return getAdviceLocaleAdapter(inferMedicationLocale(text)).referentIdentity?.(text) ?? text;
}

/** Only an uncoded primary Object can request lexical material identity.
 * Its lookup may invoke a registered source-language detector. */
export function needsMedicationMaterialReference(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Object && !argument.relation && !argument.conceptId &&
    !argument.coding && !argument.codings?.length && !argument.components?.length && !argument.quantity;
}

/** A selected uncoded reference keeps its own source identity. Registered
 * wording is available only after the material-reference proof below. */
export function registeredMedicationMaterialReference(argument: AdviceArgument, locale?: string): Readonly<Record<string, string>> | undefined {
  if (!needsMedicationMaterialReference(argument)) return undefined;
  const text = normalizeLoosePhraseKey(argument.text);
  if (argument.normalized !== undefined && normalizeLoosePhraseKey(argument.normalized) !== text) return undefined;
  const registered = getAdviceLocaleAdapter(inferMedicationLocale(argument.text)).medicationConditions
    ?.medicationTargetReferences?.get(text);
  if (!registered) return undefined;
  // Locale selects wording for an already registered reference, never its
  // lexical identity or the selected material that licenses the reference.
  const labels = argument.medicationReferenceI18n ?? (locale
    ? getAdviceLocaleAdapter(locale).medicationConditions?.medicationTargetReferences?.get(text) : undefined) ?? registered;
  return preservesAdviceTranslations(argument.i18n, labels) ? labels : undefined;
}

function completeMedicationMaterial(argument: AdviceArgument): boolean {
  if (argument.role !== AdviceArgumentRole.Object && argument.role !== AdviceArgumentRole.Theme) return false;
  if (argument.conceptId) return argument.conceptId === "product" || argument.conceptId === "medication-dose" ||
    isMedicationDosageFormConcept(argument.conceptId);
  if (argument.coding || argument.codings?.length) return false;
  const heads = argument.components?.filter(component => component.role === "head");
  const coding = heads?.length === 1 ? heads[0].coding : undefined;
  return Boolean(coding?.code && isMedicationDosageFormConcept(
    getMedicationInstructionConcept(coding.code, coding.system)?.code));
}

/** A repeated, qualified medication can license a shared-reference check
 * without a pronoun. Neither a form code alone nor a shared opaque noun
 * identifies a medication. The registered matcher still checks identity. */
export function repeatedMedicationMaterial(left: AdviceFrame, right: AdviceFrame): boolean {
  if (left.relation || right.relation || left.span.end > right.span.start) return false;
  const a = materialReferent(left), b = materialReferent(right);
  return !!a && !!b && a.role === b.role && !a.relation && !b.relation && !a.quantity && !b.quantity &&
    !!a.components?.some(component => component.role === "qualifier" && component.text) &&
    completeMedicationMaterial(a) && completeMedicationMaterial(b) &&
    equalStructuredValues(a.components, b.components);
}

function framesShareMaterialReferent(
  left: AdviceFrame,
  right: AdviceFrame,
  allFrames: readonly AdviceFrame[],
  locale?: string
): boolean {
  const a = materialReferent(left);
  const b = materialReferent(right);
  // A body-site argument is not an administered medication referent.
  if (a?.role === AdviceArgumentRole.Site || b?.role === AdviceArgumentRole.Site) return false;
  if (!a && !b) return true;
  const aReference = a && registeredMedicationMaterialReference(a, locale);
  const bReference = b && registeredMedicationMaterialReference(b, locale);
  if (a && b && !aReference && !bReference) {
    if (a.conceptId && b.conceptId && a.conceptId !== b.conceptId) return false;
    const leftKey = referentIdentity(a);
    const rightKey = referentIdentity(b);
    // Two objects of the same drug class or SNOMED product type are not
    // necessarily the same physical medication; require explicit identity.
    return Boolean(leftKey && leftKey === rightKey);
  }
  const explicitFrame = a && !aReference ? left : b && !bReference ? right : undefined;
  const impliedFrame = explicitFrame === left ? right : left;
  const explicitReferent = explicitFrame === left ? a : b;
  if (!explicitFrame || !explicitReferent || explicitFrame.span.end > impliedFrame.span.start) return false;
  // A registered reference needs a complete selected medication; an arbitrary
  // earlier object or two unbound pronouns cannot supply that identity.
  if ((aReference || bReference) && !completeMedicationMaterial(explicitReferent)) return false;
  const key = referentIdentity(explicitReferent);
  // Both omitted-object ellipsis and the registered reference use the same
  // ordered proof, with no intervening distinct explicit material.
  return !allFrames.some((frame) => {
    if (frame === left || frame === right ||
        frame.span.start < explicitFrame.span.end ||
        frame.span.end > impliedFrame.span.start) return false;
    const other = materialReferent(frame);
    return Boolean(other && !registeredMedicationMaterialReference(other, locale) &&
      (other.role === AdviceArgumentRole.Site || referentIdentity(other) !== key));
  });
}

/** Bind a reference or omitted object only when its complete medication
 * antecedent is among the actual selected daughters. Omitted material keeps
 * the actual argument array; locale adds wording only to an authored reference. */
export function boundAdviceMaterialReferenceArguments(
  frame: AdviceFrame, allFrames: readonly AdviceFrame[], locale?: string,
  antecedents: readonly AdviceFrame[] = allFrames
): AdviceArgument[] | undefined {
  const reference = materialReferent(frame);
  if (!reference) {
    // The existing ordered shared-referent proof also licenses an omitted
    // object. Do not manufacture an argument or infer identity from two verbs.
    for (const candidate of antecedents) {
      if (candidate === frame) continue;
      const material = materialReferent(candidate);
      if (material && completeMedicationMaterial(material) &&
          framesShareMaterialReferent(candidate, frame, allFrames)) return frame.args;
    }
    return undefined;
  }
  const registered = registeredMedicationMaterialReference(reference);
  if (!registered || !antecedents.some(candidate =>
      candidate !== frame && framesShareMaterialReferent(candidate, frame, allFrames))) return undefined;
  const labels = (locale ? getAdviceLocaleAdapter(locale).medicationConditions
    ?.medicationTargetReferences?.get(normalizeLoosePhraseKey(reference.text)) : undefined) ?? registered;
  if (reference.medicationReferenceI18n && preservesAdviceTranslations(labels, reference.i18n))
    return frame.args;
  const i18n = { ...labels, ...reference.i18n };
  return frame.args.map(argument => argument === reference
    ? { ...argument, i18n, medicationReferenceI18n: i18n } : argument);
}

/** Select the actual witness for shared-reference constraints. */
function matchingFramesShareReferent(
  frames: readonly AdviceFrame[],
  members: readonly AdviceMatcher[],
  locale?: string
): AdviceFrame[] | undefined {
  const frameMatchers = members.filter(
    (item): item is AdviceMatcherFrame => "frame" in item
  );
  const options = frameMatchers.map((item) =>
    frames.filter((frame) => frameMatches(frame, item.frame))
  );
  if (options.some((matches) => !matches.length)) return undefined;
  const selected: AdviceFrame[] = [];
  const select = (index: number): boolean => {
    if (index === options.length) return true;
    for (const candidate of options[index]) {
      if (selected.some((frame) =>
        frame === candidate || !framesShareMaterialReferent(frame, candidate, frames, locale)
      )) continue;
      selected.push(candidate);
      if (select(index + 1)) return true;
      selected.pop();
    }
    return false;
  };
  return select(0) ? selected : undefined;
}

function matchesAdviceMatcher(
  frames: readonly AdviceFrame[],
  normalizedText: string,
  matcher: AdviceMatcher,
  supporting?: AdviceFrame[],
  locale?: string
): boolean {
  if ("allOf" in matcher) {
    const initialLength = supporting?.length ?? 0;
    for (const item of matcher.allOf) {
      // Direct frame daughters are selected together below, retaining the
      // exact shared-reference witness rather than all independent matches.
      if (matcher.sharedReferent && "frame" in item) continue;
      if (!matchesAdviceMatcher(frames, normalizedText, item, supporting, locale)) {
        if (supporting) supporting.length = initialLength;
        return false;
      }
    }
    if (matcher.sharedReferent) {
      const selected = matchingFramesShareReferent(frames, matcher.allOf, locale);
      if (!selected) {
        if (supporting) supporting.length = initialLength;
        return false;
      }
      supporting?.push(...selected);
    }
    return true;
  }
  if ("anyOf" in matcher) {
    for (const item of matcher.anyOf) {
      if (matchesAdviceMatcher(frames, normalizedText, item, supporting, locale)) return true;
    }
    return false;
  }
  if ("not" in matcher) {
    // A negative guard licenses the rule but never suppresses an actual action.
    return !matchesAdviceMatcher(frames, normalizedText, matcher.not, undefined, locale);
  }
  if ("frame" in matcher || "argConcept" in matcher) {
    let found = false;
    for (const frame of frames) {
      if ("frame" in matcher ? frameMatches(frame, matcher.frame) : frameHasArgConcept(frame, matcher.argConcept)) {
        if (!supporting) return true;
        supporting.push(frame);
        found = true;
      }
    }
    return found;
  }
  for (const value of matcher.normalizedTexts) {
    if (normalizedText === value) return true;
  }
  return false;
}

function adviceMatcherRequiresComposedFrames(matcher: AdviceMatcher): boolean {
  if ("frame" in matcher || "argConcept" in matcher) return true;
  if ("allOf" in matcher) return matcher.allOf.some(adviceMatcherRequiresComposedFrames);
  if ("anyOf" in matcher) return matcher.anyOf.some(adviceMatcherRequiresComposedFrames);
  if ("not" in matcher) return adviceMatcherRequiresComposedFrames(matcher.not);
  return false;
}

/**
 * Resolve semantic qualifier codings from the COMPLETE composed action program.
 * This is the existing structural matcher, with no string-based reparsing of
 * clinical instructions after FHIR projection. The optional split is
 * supplied only by a native constructor requiring positive evidence
 * on each side. Other consumers still receive every matching coding.
 */
export function matchComposedAdviceCodings(
  frames: readonly AdviceFrame[], locale?: string, supportingOccurrences?: AdviceFrame[][],
  requireSupportAcross?: number, sharedReferenceOnly = false
): AdditionalInstructionDefinition[] {
  const result: AdditionalInstructionDefinition[] = [];
  if (!frames.length) return result;
  for (const group of COMPOSED_ADVICE_GROUPS) {
    let mask = group.fallback;
    if (requireSupportAcross === undefined) {
      for (const frame of frames) mask |= group.byLemma.get(frame.predicate.lemma) ?? 0;
    } else {
      let left = group.unrestrictedSupport, right = left;
      for (let i = 0; i < frames.length; i++) {
        const frame = frames[i], lemma = frame.predicate.lemma;
        mask |= group.byLemma.get(lemma) ?? 0;
        let support = group.supportLemmas.get(lemma) ?? 0;
        for (const arg of frame.args)
          if (arg.conceptId !== undefined) support |= group.supportConcepts.get(arg.conceptId) ?? 0;
        if (i < requireSupportAcross) left |= support;
        else right |= support;
      }
      mask &= left & right;
    }
    while (mask) {
      const bit = mask & -mask;
      mask ^= bit;
      const rule = group.rules[31 - Math.clz32(bit)];
      if (sharedReferenceOnly && !("allOf" in rule.matcher && rule.matcher.sharedReferent)) continue;
      const supporting: AdviceFrame[] | undefined = supportingOccurrences ? [] : undefined;
      if (!matchesAdviceMatcher(frames, "", rule.matcher, supporting, locale)) continue;
      if (supportingOccurrences && supporting) {
        const distinct: AdviceFrame[] = [];
        for (const frame of supporting) if (distinct.indexOf(frame) < 0) distinct.push(frame);
        supportingOccurrences.push(distinct);
      }
      result.push({
        ...rule.definition,
        coding: rule.definition.coding ? { ...rule.definition.coding } : undefined,
        i18n: rule.definition.i18n ? { ...rule.definition.i18n } : undefined
      });
    }
  }
  return result;
}

/** A rule may be licensed by an exact lexical constituent OR composed frames.
 * Adding the second proof path must not invalidate a candidate already proven
 * by the first. The full procedural graph deliberately lacks some lexical
 * manner detail, so absence of graph proof is not contrary evidence.
 */
function adviceMatcherHasPositiveLexicalEvidence(matcher: AdviceMatcher): boolean {
  if ("normalizedTexts" in matcher) return matcher.normalizedTexts.length > 0;
  if ("anyOf" in matcher) return matcher.anyOf.some(adviceMatcherHasPositiveLexicalEvidence);
  if ("allOf" in matcher) return !matcher.sharedReferent &&
    matcher.allOf.some(adviceMatcherHasPositiveLexicalEvidence);
  return false;
}

/** Determine whether a rule's coding must be rechecked against scoped HPSG frames. */
export function adviceCodingNeedsComposedScope(
  system: string,
  code: string
): boolean {
  return Boolean(composedAdviceCodingDefinition(system, code));
}

/** Return the same composed-only declaration for preview lexical ownership. */
export function composedAdviceCodingDefinition(
  system: string,
  code: string
): AdditionalInstructionDefinition | undefined {
  const rule = findRuleByCoding(system, code);
  return rule && adviceMatcherRequiresComposedFrames(rule.matcher) &&
    !adviceMatcherHasPositiveLexicalEvidence(rule.matcher) ? rule.definition : undefined;
}

/** A native warning can have a registered alternative realization without
 * changing its selected predicate or modality. Only the complete, unqualified
 * operand of the matched singleton rule is eligible. This is not a frame
 * equivalence for independently provided rows, or for coding reassignment. */
export function selectedWarningWording(
  frame: AdviceFrame, coding: Pick<FhirCoding, "system" | "code" | "_system">
): "avoidance" | { effect: string; i18n?: Record<string, string> } | undefined {
  if (frame.force !== AdviceForce.Warning || frame.relation || frame.sourceRelationCoding ||
      frame.predicate.semanticComponents?.length || frame.args.length !== 1) return undefined;
  const system = codingSystemWithSnomedDefault(coding);
  const rule = coding.code && system !== undefined && findRuleByCoding(system, coding.code);
  if (!rule || rule.frames.length !== 1) return undefined;
  const template = rule.frames[0];
  if (template.force !== AdviceForce.Warning || template.polarity === AdvicePolarity.Negate ||
      template.relation || template.args.length !== 1) return undefined;
  const actual = frame.args[0], expected = template.args[0];
  const literal = normalizeAdditionalInstructionKey(actual.text);
  if (!expected.conceptId || actual.conceptId !== expected.conceptId ||
      actual.text !== expected.text && actual.text !== expected.i18n?.th &&
        literal !== expected.normalized && findExactConcept(literal)?.conceptId !== expected.conceptId ||
      !preservesAdviceArgumentFacts(actual, expected) ||
      !matchesAdviceMatcher([frame], "", rule.matcher)) return undefined;
  // Both registered predicates select the same complete Substance, including
  // a localized nominal whose lexical spelling differs from the template.
  if (!frame.modality && !template.modality && template.predicate.semanticClass === "avoidance" &&
      actual.role === AdviceArgumentRole.Substance &&
      (frame.polarity === AdvicePolarity.Negate ? frame.predicate.semanticClass === "ingest"
        : frame.predicate.lemma === template.predicate.lemma && frame.predicate.semanticClass === "avoidance"))
    return "avoidance";
  if (frame.polarity !== AdvicePolarity.Negate && template.modality && WARNING_MODALITIES.has(template.modality) &&
      frame.predicate.semanticClass === "effect" && frame.predicate.lemma === template.predicate.lemma &&
      template.predicate.semanticClass === "effect" && actual.role === AdviceArgumentRole.Object) {
    // Only a selected modal can use the stock possibility label. A direct
    // assertion needs both selected lexical labels in the same language.
    if (frame.modality) return WARNING_MODALITIES.has(frame.modality) ? { effect: expected.text } : undefined;
    const i18n = composeLocalizedRecords([frame.predicate.i18n, actual.i18n],
      (parts, locale) => joinLocalizedTokens(locale, parts));
    if (i18n) return { effect: expected.text, i18n };
  }
  return undefined;
}

/** Retain the selected occurrences whose complete qualifiers are represented by
 * the coding template. One unrepresented member does not invalidate its siblings;
 * source locations and registered lexical enrichment are not additional meaning.
 * Association without a selected locale must retain every supplied predicate label. */
export function adviceTemplateRepresentedActions(
  frames: readonly AdviceFrame[], coding: Pick<FhirCoding, "system" | "code" | "_system">, locale?: string
): AdviceFrame[] {
  const system = codingSystemWithSnomedDefault(coding);
  const rule = coding.code && system !== undefined && findRuleByCoding(system, coding.code);
  if (!rule || frames.length !== rule.frames.length) return [];
  const remaining = rule.frames.slice();
  const represented: AdviceFrame[] = [];
  for (const frame of frames) {
    if (frame.predicate.semanticComponents?.length) continue;
    const selectedLabel = locale === undefined ? undefined : localizedValue(frame.predicate.i18n, locale);
    const index = remaining.findIndex(template =>
      frame.predicate.lemma === template.predicate.lemma &&
      frame.predicate.semanticClass === template.predicate.semanticClass &&
      (frame.polarity ?? AdvicePolarity.Affirm) === (template.polarity ?? AdvicePolarity.Affirm) &&
      frame.modality === template.modality && frame.relation === template.relation &&
      preservesAdviceCoding(frame.sourceRelationCoding, template.sourceRelationCoding) &&
      (frame.predicate.display === undefined || frame.predicate.display === template.predicate.display) &&
      (frame.predicate.realizer === undefined || frame.predicate.realizer === template.predicate.realizer) &&
      (frame.predicate.realizerConfig === undefined || equalStructuredValues(frame.predicate.realizerConfig, template.predicate.realizerConfig)) &&
      preservesAdviceCodings(frame.predicate.codings, template.predicate.codings) &&
      (locale === undefined ? preservesAdviceTranslations(frame.predicate.i18n, template.predicate.i18n)
        : selectedLabel === undefined || selectedLabel === localizedValue(template.predicate.i18n, locale)) &&
      correspondingAdviceArguments(template.args, frame.args, (expected, actual) => {
        const literal = expected.normalized;
        if (actual.text !== expected.text && normalizeAdditionalInstructionKey(actual.text) !== literal ||
            actual.normalized !== undefined && actual.normalized !== actual.text &&
              actual.normalized !== expected.text && normalizeAdditionalInstructionKey(actual.normalized) !== literal ||
            actual.conceptId !== expected.conceptId) return false;
        return preservesAdviceArgumentFacts(actual, expected);
      }));
    if (index < 0) continue;
    remaining.splice(index, 1);
    represented.push(frame);
  }
  return represented;
}

/** Locate the guard in the exact localized template only after the
 * complete selected frame set has been proved. An opaque or independently
 * worded row cannot establish a clause position. */
export function localizedStockGuardClause(
  coding: Pick<FhirCoding, "system" | "code" | "_system">, locale: string, wording: string,
  relation: AdviceRelation, target: AdviceFrame
): { clauses: string[]; index: number } | undefined {
  const system = codingSystemWithSnomedDefault(coding);
  const rule = coding.code && system !== undefined && findRuleByCoding(system, coding.code);
  if (!rule || localizedValue(rule.definition.i18n, locale) !== wording) return undefined;
  let index = -1;
  for (let i = 0; i < rule.frames.length; i++) {
    const frame = rule.frames[i];
    if (frame.relation !== relation || frame.predicate.lemma !== target.predicate.lemma ||
        (frame.polarity ?? AdvicePolarity.Affirm) !== (target.polarity ?? AdvicePolarity.Affirm) ||
        !frame.args.some(arg => arg.role === AdviceArgumentRole.Condition)) continue;
    if (index >= 0) return undefined;
    index = i;
  }
  if (index < 0) return undefined;
  const clauses = wording.split("; ");
  return clauses.length === rule.frames.length ? { clauses, index } : undefined;
}

function findRuleByCoding(system: string, code: string): AdviceCodingRule | undefined {
  return REGISTERED_ADVICE_BY_CODING.get(system)?.get(code);
}

/**
 * Retain the existing coding matcher's exact supporting action objects for
 * occurrence-aware realization. Clinical coding and wording remain with their
 * existing owners; no action identity is reconstructed from rendered text.
 */
export function composedCodedAdviceActions(
  frames: readonly AdviceFrame[],
  coding: Pick<FhirCoding, "system" | "code" | "_system"> | undefined,
  locale?: string
): AdviceFrame[] {
  const system = codingSystemWithSnomedDefault(coding);
  if (!coding?.code || system === undefined) return [];
  const rule = findRuleByCoding(system, coding.code);
  if (!rule) return [];
  const supporting: AdviceFrame[] = [];
  if (!matchesAdviceMatcher(frames, "", rule.matcher, supporting, locale)) return [];
  return supporting.filter((frame, index) => supporting.indexOf(frame) === index);
}

function createArgument(
  role: AdviceArgumentRole,
  text: string,
  normalized?: string,
  conceptId?: string,
  i18n?: Record<string, string>
): AdviceArgument {
  return {
    role,
    text,
    normalized,
    conceptId,
    ...(i18n ? { i18n: { ...i18n } } : {})
  };
}

function createFrame(
  sourceText: string,
  span: TextRange,
  force: AdviceForce,
  predicateLemma: string,
  predicateSemanticClass: string | undefined,
  args: AdviceArgument[],
  sequenceIndex: number,
  relation?: AdviceRelation,
  polarity?: AdvicePolarity,
  modality?: AdviceModality
): AdviceFrame {
  return {
    force,
    polarity,
    modality,
    predicate: {
      lemma: predicateLemma,
      semanticClass: predicateSemanticClass
    },
    relation,
    args,
    span,
    sourceText,
    sequenceIndex
  };
}

function instantiateTemplateFrames(
  templates: AdviceFrameTemplate[],
  sourceText: string,
  span: TextRange
): AdviceFrame[] {
  const frames: AdviceFrame[] = [];
  let index = 0;
  for (const template of templates) {
    const args: AdviceArgument[] = [];
    for (const templateArg of template.args) {
      args.push(
        createArgument(
          templateArg.role,
          templateArg.text,
          normalizeAdditionalInstructionKey(templateArg.text),
          templateArg.conceptId
        )
      );
    }
    frames.push(
      createFrame(
        sourceText,
        span,
        template.force,
        template.predicate.lemma,
        template.predicate.semanticClass,
        args,
        index,
        template.relation,
        template.polarity,
        template.modality
      )
    );
    index += 1;
  }
  return frames;
}

function findNormalizedLexeme(surface: string, partOfSpeech?: string): AdviceLexemeEntry | undefined {
  const key = normalizeAdditionalInstructionKey(surface);
  const bucket = LEXEMES_BY_SURFACE[key];
  if (!bucket) {
    return undefined;
  }
  for (const entry of bucket) {
    if (partOfSpeech && entry.partOfSpeech !== partOfSpeech) {
      continue;
    }
    return entry;
  }
  return undefined;
}

/** Exact style lexemes are shared by the main grammar and the standalone API. */
export function resolveAdviceStyleArgument(surface: string, sourceText = surface): AdviceArgument | undefined {
  const normalized = normalizeAdditionalInstructionKey(surface);
  const lexeme = findNormalizedLexeme(normalized);
  if (!lexeme || !STYLE_SEMANTIC_CLASSES.has(lexeme.semanticClass ?? "")) return undefined;
  const concept = findContainedConcept(normalized);
  return { ...createArgument(mapSemanticClassToRole(lexeme.semanticClass), sourceText, normalized, concept?.conceptId),
    ...(lexeme.i18n ? { i18n: { ...lexeme.i18n } } : {}) };
}

/** A complete action style keeps the same registered lexical coding while
 * occupying the action grammar's Manner role instead of the elliptical Free slot. */
export function resolveAdviceActionStyleArgument(surface: string, sourceText = surface): AdviceArgument | undefined {
  const argument = resolveAdviceStyleArgument(surface, sourceText);
  if (!argument) return undefined;
  const lexicalFrame = createFrame(sourceText, { start: 0, end: sourceText.length }, AdviceForce.Instruction,
    "take", "administration", [argument], 0);
  const rule = matchAdviceCodingRule([lexicalFrame], normalizeAdditionalInstructionKey(surface));
  const coding = cloneDefinitionCoding(rule?.definition.coding, rule?.definition.i18n);
  return { ...argument, role: argument.role === AdviceArgumentRole.Free ? AdviceArgumentRole.Manner : argument.role,
    ...(coding ? { coding, codings: [coding] } : {}),
    ...(rule?.definition.i18n ? { i18n: { ...rule.definition.i18n, ...argument.i18n } } : {}) };
}

export function resolveAdviceStyleAt(
  tokens: readonly Pick<LexToken, "canonical" | "lower">[], start: number
): { end: number; argument: AdviceArgument } | undefined {
  const first = tokens[start];
  if (!first) return undefined;
  for (const entry of STYLE_LEXEMES_BY_FIRST_WORD[first.canonical ?? first.lower] ?? []) {
    const end = start + entry.parts.length;
    if (end > tokens.length || entry.parts.some((part, index) =>
        part !== (tokens[start + index].canonical ?? tokens[start + index].lower))) continue;
    const argument = resolveAdviceStyleArgument(entry.surface);
    if (argument) return { end, argument };
  }
  const argument = resolveAdviceStyleArgument(first.canonical ?? first.lower);
  return argument ? { end: start + 1, argument } : undefined;
}

/** Installed, finite terminology for an elliptical negative Substance. A
 * lexical warning lead is not a generic negative predicate or a drug. */
export const negativeNominalLeadForms:readonly string[]=ADVICE_TERMINOLOGY.grammar.negativeNominalLeads;
/** Original effect nouns license lexical identity, not a free medication or
 * an assertion that a patient actually has the finding. */
export const adviceEffectNominals=ADVICE_TERMINOLOGY.concepts.filter(c=>
 ELLIPTICAL_EFFECT_SEMANTIC_CLASSES.has(c.semanticClass));
export const adviceSubstanceNominals=ADVICE_TERMINOLOGY.concepts.filter(c=>
 SEMANTIC_CLASS_ROLES[c.semanticClass]===AdviceArgumentRole.Substance&&!c.implicitRelation);
export function isAdviceNegativeNominalLead(surface: string): boolean {
  return NEGATIVE_NOMINAL_LEADS.has(normalizeAdditionalInstructionKey(surface));
}

/** Existing advice terminology supplies manner modifiers to the main action
 * grammar. It is lexical evidence, not a second clause parser. */
export function resolveAdviceMannerModifier(surface: string):
  { lemma: string; i18n?: Record<string, string> } | undefined {
  const entry = findNormalizedLexeme(surface, "modifier");
  if (entry?.semanticClass !== "amount_style") return;
  // A modifier attached to its verb takes the registered suffix,
  // not the standalone imperative of the advice row.
  const wording = entry.i18n ?? REGISTERED_ADVICE_BY_TEXT.get(entry.lemma)?.definition.verbSuffixI18n;
  return { lemma: entry.lemma, i18n: wording ? { ...wording } : undefined };
}

function findContainedConcept(normalized: string): AdviceConceptEntry | undefined {
  const exact = findExactConcept(normalized);
  if (exact) return exact;
  let best: AdviceConceptEntry | undefined;
  let bestLength = 0;
  for (const entry of CONCEPT_LIST) {
    const key = normalizeAdditionalInstructionKey(entry.surface);
    if (!key) {
      continue;
    }
    if (normalized !== key && !normalized.includes(key)) {
      continue;
    }
    if (key.length <= bestLength) {
      continue;
    }
    best = entry;
    bestLength = key.length;
  }
  return best;
}

function findExactConcept(normalized: string): AdviceConceptEntry | undefined {
  const bucket = CONCEPTS_BY_SURFACE[normalized];
  if (!bucket) {
    return undefined;
  }
  for (const entry of bucket) {
    return entry;
  }
  return undefined;
}

function findVerbLexeme(word: string): AdviceLexemeEntry | undefined {
  return findNormalizedLexeme(word, "verb");
}

function findVerbLemma(word: string): string | undefined {
  return findVerbLexeme(word)?.lemma;
}

function findModalLexeme(word: string): AdviceLexemeEntry | undefined {
  const entry = findNormalizedLexeme(word, "modifier");
  if (!entry || entry.semanticClass !== "modal") {
    return undefined;
  }
  return entry;
}

function mapModalLemmaToModality(lemma: string | undefined): AdviceModality | undefined {
  return enumValue<AdviceModality>(AdviceModality, lemma);
}

function containsConceptId(normalized: string, conceptId: string): boolean {
  const keys = CONCEPT_KEYS_BY_ID[conceptId];
  if (!keys) {
    return false;
  }
  for (const key of keys) {
    if (normalized === key || normalized.includes(key)) {
      return true;
    }
  }
  return false;
}

function containsVerbLemma(words: string[], lemma: string): boolean {
  for (const word of words) {
    if (findVerbLemma(word) === lemma) {
      return true;
    }
  }
  return false;
}

function containsVerbSequence(words: string[], leadLemma: string, targetLemma: string): boolean {
  for (let index = 0; index + 1 < words.length; index += 1) {
    if (findVerbLemma(words[index]) !== leadLemma) {
      continue;
    }
    if (findVerbLemma(words[index + 1]) === targetLemma) {
      return true;
    }
  }
  return false;
}

interface AdviceNegationPrefixMatch {
  end: number;
  modality?: AdviceModality;
}

function consumeNegationPrefix(words: string[], start: number): AdviceNegationPrefixMatch | undefined {
  if (start >= words.length) return undefined;
  for (const prefix of ADVICE_TERMINOLOGY.grammar.negationPrefixes) {
    if (start + prefix.parts.length > words.length) continue;
    const matched = prefix.parts.every((part, offset) => words[start + offset] === part);
    if (!matched) continue;
    return {
      end: start + prefix.parts.length,
      modality: mapModalLemmaToModality(prefix.modality)
    };
  }
  return undefined;
}

function parseLeadingClauseFeatures(words: string[]): AdviceClausePrefix | undefined {
  let cursor = skipLeadingNoise(words);
  if (cursor >= words.length) return undefined;

  let modality: AdviceModality | undefined;
  const modalLexeme = findModalLexeme(words[cursor]);
  if (modalLexeme) {
    modality = mapModalLemmaToModality(modalLexeme.lemma);
    cursor += 1;
  }
  if (cursor >= words.length) return { cursor, modality };

  const negation = consumeNegationPrefix(words, cursor);
  if (!negation) return { cursor, modality };
  return {
    cursor: negation.end,
    modality: negation.modality ?? modality,
    polarity: AdvicePolarity.Negate
  };
}

function deriveClauseForce(
  sequenceCount: number,
  context: AdviceParseContext,
  _predicateLemma: string,
  predicateSemanticClass: string | undefined,
  polarity: AdvicePolarity | undefined,
  modality: AdviceModality | undefined
): AdviceForce {
  if (sequenceCount > 1) return AdviceForce.Sequence;
  if (predicateSemanticClass && WARNING_PREDICATE_SEMANTIC_CLASSES.has(predicateSemanticClass)) {
    return AdviceForce.Warning;
  }
  if (modality && WARNING_MODALITIES.has(modality)) return AdviceForce.Warning;
  if (modality && CAUTION_MODALITIES.has(modality)) return AdviceForce.Caution;
  if (polarity === AdvicePolarity.Negate) return AdviceForce.Warning;
  return context.defaultForce ?? AdviceForce.Instruction;
}

function containsNegatedVerb(words: string[], lemma: string): boolean {
  for (let index = 0; index < words.length; index += 1) {
    const negation = consumeNegationPrefix(words, index);
    if (negation && negation.end < words.length && findVerbLemma(words[negation.end]) === lemma) {
      return true;
    }
  }
  return false;
}

function mapSemanticClassToRole(semanticClass: string | undefined): AdviceArgumentRole {
  const configured = semanticClass ? SEMANTIC_CLASS_ROLES[semanticClass] : undefined;
  return enumValue<AdviceArgumentRole>(AdviceArgumentRole, configured) ?? AdviceArgumentRole.Object;
}

function withoutNominalArticle(text: string): string {
  const end = text.indexOf(" ");
  return end > 0 && INSTRUCTION_NOMINAL_ARTICLES.has(text.slice(0, end).toLowerCase())
    ? text.slice(end + 1).trim() : text;
}

function symptomAdviceArgument(normalized: string, sourceText: string, preferredRole?: AdviceArgumentRole): AdviceArgument | undefined {
  const symptom = resolveSymptomDefinition(normalized);
  if (symptom) {
    // A governed Site keeps its authored symptom nominal without treating a
    // disorder code as anatomical coding. Other slots retain the coded Object.
    if (preferredRole === AdviceArgumentRole.Site)
      return { role: preferredRole, text: sourceText, normalized: sourceText.toLowerCase() };
    const coding = symptom.coding ? { ...symptom.coding } : undefined;
    return {
      role: AdviceArgumentRole.Object,
      text: sourceText,
      normalized: symptom.text?.toLowerCase() ?? normalized,
      conceptId: coding?.code ?? symptom.text ?? normalized,
      coding,
      codings: coding ? [coding] : undefined,
      i18n: {
        en: symptom.text ? symptom.text.charAt(0).toLowerCase() + symptom.text.slice(1) : sourceText,
        ...(symptom.i18n ?? {})
      }
    };
  }
  return undefined;
}

/** A modal warning can select an already declared effect nominal without an overt verb. */
export function resolveAdviceEllipticalEffectAt(
  tokens: readonly Pick<LexToken, "canonical" | "lower">[], start: number
): { end: number; modality: AdviceModality; argument: AdviceArgument } | undefined {
  const first = tokens[start];
  if (!first) return undefined;
  const modality = mapModalLemmaToModality(findModalLexeme(first.canonical ?? first.lower)?.lemma);
  if (!modality || !WARNING_MODALITIES.has(modality)) return undefined;
  const nominal = tokens[start + 1], surface = nominal && (nominal.canonical ?? nominal.lower);
  const concept = surface && findExactConcept(surface);
  if (!concept || !ELLIPTICAL_EFFECT_SEMANTIC_CLASSES.has(concept.semanticClass)) return undefined;
  return { end: start + 2, modality,
    argument: createArgument(mapSemanticClassToRole(concept.semanticClass), surface, surface, concept.conceptId) };
}

/** Exact advice nominals share their existing lexical identity with action arguments. */
export function resolveAdviceNominalArgument(surface: string, sourceText = surface, preferredRole?: AdviceArgumentRole): AdviceArgument | undefined {
  const normalized = normalizeAdditionalInstructionKey(surface);
  const concept = findExactConcept(withoutNominalArticle(normalized));
  if (concept) {
    if (STYLE_SEMANTIC_CLASSES.has(concept.semanticClass ?? "")) return undefined;
    const argument = createArgument(mapSemanticClassToRole(concept.semanticClass),
      sourceText, normalized, concept.conceptId, concept.i18n);
    const relation = parseAdviceRelation(concept.implicitRelation);
    if (relation) argument.relation = relation;
    return argument;
  }
  return symptomAdviceArgument(normalized, sourceText, preferredRole);
}


/** A locale may select one canonical token for a complete declared compound. */
function canonicalCompoundAdviceNominal(
  token: Pick<LexToken, "canonical"> | undefined
): AdviceArgument | undefined {
  if (!token?.canonical || token.canonical.indexOf(" ") < 0) return undefined;
  const surface = normalizeAdditionalInstructionKey(token.canonical);
  return CONCEPTS_BY_SURFACE[surface] ? resolveAdviceNominalArgument(surface) : undefined;
}

/** A complete compound nominal retains its lexical owner when its final word
 * also names a generic event. Only declared compounds ending at that word are checked. */
export function resolveCompoundAdviceNominalEndingAt(
  tokens: readonly Pick<LexToken, "canonical" | "lower">[], endExclusive: number
): { start: number; argument: AdviceArgument } | undefined {
  const last = tokens[endExclusive - 1];
  const canonical = canonicalCompoundAdviceNominal(last);
  if (canonical) return { start: endExclusive - 1, argument: canonical };
  const candidates = last && COMPOUND_CONCEPTS_BY_LAST_WORD[last.canonical ?? last.lower];
  if (!candidates) return undefined;
  for (const candidate of candidates) {
    const start = endExclusive - candidate.parts.length;
    if (start < 0) continue;
    let index = 0;
    while (index < candidate.parts.length &&
      (tokens[start + index].canonical ?? tokens[start + index].lower) === candidate.parts[index]) index++;
    if (index !== candidate.parts.length) continue;
    const argument = resolveAdviceNominalArgument(candidate.surface);
    if (argument) return { start, argument };
  }
  return undefined;
}


/** The same declared compound owner resolves a complete following conjunct. */
export function resolveCompoundAdviceNominalAt(
  tokens: readonly Pick<LexToken, "canonical" | "lower">[], start: number
): { end: number; argument: AdviceArgument } | undefined {
  const first = tokens[start];
  const canonical = canonicalCompoundAdviceNominal(first);
  if (canonical) return { end: start + 1, argument: canonical };
  const candidates = first && COMPOUND_CONCEPTS_BY_FIRST_WORD[first.canonical ?? first.lower];
  if (!candidates) return undefined;
  for (const candidate of candidates) {
    const end = start + candidate.parts.length;
    if (end > tokens.length) continue;
    let index = 0;
    while (index < candidate.parts.length &&
      (tokens[start + index].canonical ?? tokens[start + index].lower) === candidate.parts[index]) index++;
    if (index !== candidate.parts.length) continue;
    const argument = resolveAdviceNominalArgument(candidate.surface);
    if (argument) return { end, argument };
  }
  return undefined;
}

function bodySiteAdviceArgument(text: string): AdviceArgument | undefined {
  const cleaned = cleanFreeText(text);
  const withoutArticle = withoutNominalArticle(cleaned);
  const resolveOne = (value: string) => resolveBodySitePhrase(value, undefined, {
    allowTerminalModifierInheritance: true
  });
  const direct = resolveOne(withoutArticle);
  if (direct?.coding || direct?.definition || direct?.spatialRelation) {
    const coding = direct.coding ? { ...direct.coding } : undefined;
    return {
      role: AdviceArgumentRole.Site,
      text: cleaned,
      normalized: direct.displayText,
      conceptId: direct.resolutionCanonical,
      coding,
      codings: coding ? [coding] : undefined,
      i18n: { en: cleaned }
    };
  }
  const match = matchAdviceSiteCoordination(withoutArticle, inferMedicationLocale(withoutArticle));
  if (!match) return undefined;
  const left = resolveOne(withoutNominalArticle(match.left));
  const right = resolveOne(withoutNominalArticle(match.right));
  if (!(left?.coding || left?.definition) || !(right?.coding || right?.definition)) return undefined;
  const connector = match.connector;
  const leftI18n = left.definition?.i18n ?? left.coding?.i18n;
  const rightI18n = right.definition?.i18n ?? right.coding?.i18n;
  const coordinatedI18n = composeLocalizedRecords(
    [leftI18n, ACTION_COORDINATION_CONNECTOR_I18N[connector], rightI18n],
    ([leftText, connectorText, rightText], locale) =>
      joinLocalizedTokens(locale, [leftText, connectorText, rightText])
  );
  return {
    role: AdviceArgumentRole.Site,
    text: cleaned,
    normalized: withoutArticle,
    i18n: { en: cleaned, ...(coordinatedI18n ?? {}) }
  };
}

export function classifyArgument(text: string, completeNominal = false): AdviceArgument {
  const cleaned = cleanFreeText(text);
  const normalized = normalizeAdditionalInstructionKey(cleaned);
  if (!normalized) {
    return createArgument(AdviceArgumentRole.Free, cleaned, normalized);
  }

  // The main typed argument vocabulary owns exact clinical material
  // compounds, including qualitative quantity. Prefer it over the older
  // advice-only substring lexicon to avoid erasing a meaningful modifier.
  const nominal = completeNominal ? withoutNominalArticle(normalized) : normalized;
  const shared = resolveMedicationInstructionConcept(cleaned) ??
    resolveMedicationInstructionConcept(nominal);
  const concept = completeNominal ? findExactConcept(nominal) : findContainedConcept(normalized);
  // Existing advice meal-state/clinical roles outrank a generic shared noun.
  // Within the SAME typed role, prefer the exact shared lexical concept,
  // which preserves a qualified material instead of collapsing it to water.
  const sharedIsSpecific = Boolean(shared && (!concept ||
    shared.role === mapSemanticClassToRole(concept.semanticClass) &&
      shared.code !== concept.conceptId));
  if (shared && sharedIsSpecific) return {
    role: shared.role,
    text: cleaned,
    normalized: shared.display,
    conceptId: shared.code,
    i18n: { en: shared.display, ...(shared.i18n ?? {}) }
  };
  if (concept) {
    return createArgument(
      mapSemanticClassToRole(concept.semanticClass),
      cleaned,
      normalized,
      concept.conceptId, concept.i18n
    );
  }

  const site = bodySiteAdviceArgument(cleaned);
  if (site) return site;

  const symptom = symptomAdviceArgument(normalized, cleaned);
  if (symptom) return symptom;

  const parts = normalized.split(" ");
  if (parts.length >= 2 && (!completeNominal || parts.length === 2)) {
    const first = parts[0];
    const second = parts[1];
    if (/^[0-9]+(?:\.[0-9]+)?$/.test(first) && DURATION_UNIT_WORDS.has(second)) {
      return createArgument(AdviceArgumentRole.Duration, cleaned, normalized);
    }
  }

  if (SIMPLE_TIME_WORDS.has(normalized)) {
    return createArgument(AdviceArgumentRole.Time, cleaned, normalized, normalized);
  }

  return createArgument(completeNominal ? AdviceArgumentRole.Free : AdviceArgumentRole.Object, cleaned, normalized);
}

function trimSegment(text: string, start: number, end: number): AdviceSegment | undefined {
  while (start < end) {
    const char = text[start];
    if (/\s/.test(char) || char === "," || char === ";" || char === ":" || char === "-" || char === ".") {
      start += 1;
      continue;
    }
    break;
  }
  while (end > start) {
    const char = text[end - 1];
    if (/\s/.test(char) || char === "," || char === ";" || char === ":" || char === "-" || char === ".") {
      end -= 1;
      continue;
    }
    break;
  }
  if (end <= start) {
    return undefined;
  }
  return {
    text: text.slice(start, end),
    range: { start, end }
  };
}

function splitInstructionSegments(sourceText: string, baseRange: TextRange): AdviceSegment[] {
  const segments: AdviceSegment[] = [];
  let segmentStart = 0;
  let lineTokens: LexToken[] | undefined;
  let nextLineToken = 0;
  for (let index = 0; index < sourceText.length; index++) {
    const char = sourceText[index];
    if (char !== ";" && char !== "." && char !== "!" && char !== "?" && char !== "\n" && char !== "\r") {
      continue;
    }
    if (char === "\n" || char === "\r") {
      // A line wrap inside a registered directive, or between that directive
      // and its head, does not finish the instruction. Completed action lines
      // retain the ordinary independent boundary and original source offsets.
      lineTokens ??= lexInput(sourceText);
      while (nextLineToken < lineTokens.length && lineTokens[nextLineToken].sourceEnd <= index) nextLineToken++;
      let continuesDirective = false;
      for (const prefix of ACTION_DIRECTIVE_PREFIXES) {
        for (let start = Math.max(0, nextLineToken - prefix.parts.length); start < nextLineToken; start++) {
          if (lineTokens[start].sourceStart < segmentStart || start + prefix.parts.length < nextLineToken) continue;
          if (prefix.parts.every((part, offset) => {
            const token = lineTokens![start + offset];
            return token && (token.canonical ?? token.lower) === part;
          })) { continuesDirective = true; break; }
        }
        if (continuesDirective) break;
      }
      if (continuesDirective) continue;
    }
    if (char === ".") {
      const previous = index > 0 ? sourceText[index - 1] : "";
      const next = index + 1 < sourceText.length ? sourceText[index + 1] : "";
      if (/\d/.test(previous) && /\d/.test(next)) {
        continue;
      }
    }
    const trimmed = trimSegment(sourceText, segmentStart, index);
    if (trimmed) {
      segments.push({
        text: trimmed.text,
        range: {
          start: baseRange.start + trimmed.range.start,
          end: baseRange.start + trimmed.range.end
        }
      });
    }
    segmentStart = index + 1;
  }
  const finalTrimmed = trimSegment(sourceText, segmentStart, sourceText.length);
  if (finalTrimmed) {
    segments.push({
      text: finalTrimmed.text,
      range: {
        start: baseRange.start + finalTrimmed.range.start,
        end: baseRange.start + finalTrimmed.range.end
      }
    });
  }
  if (segments.length) {
    return segments;
  }
  const single = trimSegment(sourceText, 0, sourceText.length);
  if (!single) {
    return [];
  }
  return [
    {
      text: single.text,
      range: {
        start: baseRange.start + single.range.start,
        end: baseRange.start + single.range.end
      }
    }
  ];
}

function splitSequenceSegments(
  sourceText: string, baseRange: TextRange, tokens: readonly LexToken[]
): AdviceSegment[] {
  if (!tokens.length) {
    return [];
  }
  const segments: AdviceSegment[] = [];
  let segmentStart = 0;
  let leading = true;
  let trimmedPrefix = false;
  for (const token of tokens) {
    const word = normalizeAdditionalInstructionKey(token.canonical ?? token.original);
    if (leading && LEADING_NOISE_WORDS.has(word)) {
      segmentStart = token.sourceEnd;
      trimmedPrefix = true;
      continue;
    }
    leading = false;
    if (!SEQUENCE_MARKERS.has(word)) {
      continue;
    }
    const trimmed = trimSegment(sourceText, segmentStart, token.sourceStart);
    if (trimmed) {
      segments.push({
        text: trimmed.text,
        range: {
          start: baseRange.start + trimmed.range.start,
          end: baseRange.start + trimmed.range.end
        }
      });
    }
    segmentStart = token.sourceEnd;
    leading = true;
  }
  const finalTrimmed = trimSegment(sourceText, segmentStart, sourceText.length);
  if (finalTrimmed) {
    segments.push({
      text: finalTrimmed.text,
      range: {
        start: baseRange.start + finalTrimmed.range.start,
        end: baseRange.start + finalTrimmed.range.end
      }
    });
  }
  if (segments.length > 1 || trimmedPrefix) {
    return segments;
  }
  return [
    {
      text: sourceText,
      range: baseRange
    }
  ];
}

function isKnownVerb(word: string): boolean {
  const entry = findNormalizedLexeme(word, "verb");
  return Boolean(entry);
}

function isAdministrationWord(word: string): boolean {
  return ADMINISTRATION_PREDICATES.has(word);
}

function isRelationWord(word: string): AdviceRelation | undefined {
  return resolveAdviceRelationSurface(word);
}

function parseAdviceRelation(value: string | undefined): AdviceRelation | undefined {
  return enumValue<AdviceRelation>(AdviceRelation, value);
}

function normalizeWords(text: string, range?: { tokens: readonly LexToken[]; start: number; end: number }): string[] {
  const normalized = normalizeAdditionalInstructionKey(text);
  if (!normalized) return [];
  // The registered pack owns segmentation; advice reuses its lexical surfaces.
  if (getMedicationLexerLocalePack(inferMedicationLocale(text, "en"))?.requiresWordSegmentation) {
    const tokens = range?.tokens ?? lexInput(text);
    const words: string[] = [];
    for (let index = range?.start ?? 0; index < (range?.end ?? tokens.length); index++) {
      const word = tokens[index].original.toLowerCase().trim();
      if (word) words.push(word);
    }
    if (words.length > normalized.split(" ").length) return words;
  }
  return normalized.split(" ");
}

function skipLeadingNoise(words: string[]): number {
  let cursor = 0;
  while (cursor < words.length && LEADING_NOISE_WORDS.has(words[cursor])) {
    cursor += 1;
  }
  if (
    cursor + 1 < words.length &&
    isAdministrationWord(words[cursor]) &&
    isRelationWord(words[cursor + 1])
  ) {
    cursor += 1;
  }
  // A quantified temporal prefix contributes authored meaning. Its timing
  // owner may retain it as opaque; the advice fallback must not discard it.
  return cursor;
}

function createDefaultForce(sequenceCount: number, sequenceIndex: number, context: AdviceParseContext): AdviceForce {
  if (sequenceCount > 1 || sequenceIndex > 0) {
    return AdviceForce.Sequence;
  }
  return context.defaultForce ?? AdviceForce.Instruction;
}

function tryParseRelationInstruction(
  sourceText: string,
  span: TextRange,
  context: AdviceParseContext,
  sequenceIndex: number,
  sequenceCount: number,
  words: string[],
  tokens: readonly LexToken[],
  tokenOffset: number,
  tokenStart: number,
  tokenEnd: number
): AdviceFrame[] | undefined {
  if (!words.length) {
    return undefined;
  }
  let cursor = skipLeadingNoise(words);
  const relation = cursor < words.length ? isRelationWord(words[cursor]) : undefined;
  if (!relation) {
    return undefined;
  }
  cursor += 1;
  if (cursor >= words.length) {
    return undefined;
  }
  let objectText = words.slice(cursor).join(" ");
  // The selected relation owns the complete authored nominal. Reuse this
  // invocation's lexical spans so list punctuation and qualifiers survive.
  for (let index = tokenStart; index < tokenEnd; index++) {
    const token = tokens[index];
    if (token.sourceStart + tokenOffset < span.start) continue;
    if (token.sourceEnd + tokenOffset > span.end) break;
    if (isRelationWord(normalizeAdditionalInstructionKey(token.original)) !== relation) continue;
    objectText = sourceText.slice(token.sourceEnd + tokenOffset - span.start).trim();
    break;
  }
  if (!objectText) {
    return undefined;
  }
  const force = createDefaultForce(sequenceCount, sequenceIndex, context);
  // An implicit administration requires a complete nominal daughter. A
  // contained concept does not license the surrounding instruction as one.
  // Accompaniment keeps its established open material-object admission.
  const argument = classifyArgument(objectText, !relationHasSemanticClass(relation, "accompaniment"));
  if (argument.role === AdviceArgumentRole.Free) return undefined;
  const args = [argument];
  return [
    createFrame(
      sourceText,
      span,
      force,
      context.defaultPredicate,
      "administration",
      args,
      sequenceIndex,
      relation
    )
  ];
}

function tryParseImplicitConceptInstruction(
  sourceText: string,
  span: TextRange,
  context: AdviceParseContext,
  sequenceIndex: number,
  sequenceCount: number,
  words: string[],
  tokens: readonly LexToken[],
  tokenStart: number,
  tokenEnd: number
): AdviceFrame[] | undefined {
  if (!words.length) {
    return undefined;
  }
  const cursor = skipLeadingNoise(words);
  if (cursor >= words.length) {
    return undefined;
  }
  if (isRelationWord(words[cursor]) || isKnownVerb(words[cursor])) {
    return undefined;
  }
  const conceptText = words.slice(cursor).join(" ");
  if (!conceptText) {
    return undefined;
  }
  const concept = findExactConcept(conceptText);
  const compound = !concept && cursor === 0
    ? resolveCompoundAdviceNominalAt(tokens, tokenStart) : undefined;
  const selected = compound?.end === tokenEnd ? compound.argument : undefined;
  const relation = concept ? parseAdviceRelation(concept.implicitRelation) : selected?.relation;
  if (!relation) {
    return undefined;
  }
  return [
    createFrame(
      sourceText,
      span,
      createDefaultForce(sequenceCount, sequenceIndex, context),
      context.defaultPredicate,
      "administration",
      [concept ? createArgument(
        mapSemanticClassToRole(concept.semanticClass),
        conceptText,
        conceptText,
        concept.conceptId, concept.i18n
      ) : { ...selected!, text: sourceText }],
      sequenceIndex,
      relation
    )
  ];
}

function parseEmbeddedAvoidanceFrames(
  words: string[],
  normalized: string,
  sourceText: string,
  span: TextRange,
  sequenceIndex: number,
  sequenceCount: number
): AdviceFrame[] {
  const frames: AdviceFrame[] = [];
  const force = sequenceCount > 1 ? AdviceForce.Sequence : AdviceForce.Warning;

  if (
    containsConceptId(normalized, "alcohol") &&
    (
      containsVerbLemma(words, "avoid") ||
      containsNegatedVerb(words, "drink") ||
      (words.length >= 2 && NEGATIVE_NOMINAL_LEADS.has(words[0]))
    )
  ) {
    frames.push(
      createFrame(
        sourceText,
        span,
        force,
        "avoid",
        "avoidance",
        [createArgument(AdviceArgumentRole.Substance, "alcohol", "alcohol", "alcohol")],
        sequenceIndex
      )
    );
  }

  if (containsVerbSequence(words, "avoid", "drive") || containsNegatedVerb(words, "drive")) {
    frames.push(
      createFrame(
        sourceText,
        span,
        force,
        "drive",
        "activity",
        [],
        sequenceIndex,
        undefined,
        AdvicePolarity.Negate
      )
    );
  }

  return frames;
}

function tryParseNegativeRelationInstruction(
  sourceText: string,
  span: TextRange,
  context: AdviceParseContext,
  sequenceIndex: number,
  sequenceCount: number,
  words: string[]
): AdviceFrame[] | undefined {
  if (words.length < 3) return undefined;
  const prefix = parseLeadingClauseFeatures(words);
  if (!prefix || prefix.polarity !== AdvicePolarity.Negate || prefix.cursor >= words.length) return undefined;
  const relation = isRelationWord(words[prefix.cursor]) ?? resolveActionRelationSurface(words[prefix.cursor]);
  if (!relation) return undefined;
  const targetText = words.slice(prefix.cursor + 1).join(" ");
  if (!targetText) return undefined;
  const argument = classifyArgument(targetText);
  if (argument.role !== AdviceArgumentRole.Site && argument.role !== AdviceArgumentRole.Destination) {
    return undefined;
  }
  return [createFrame(
    sourceText,
    span,
    sequenceCount > 1 ? AdviceForce.Sequence : AdviceForce.Warning,
    "apply",
    "administration",
    [argument],
    sequenceIndex,
    relation,
    AdvicePolarity.Negate
  )];
}

function tryParseNoObjectInstruction(
  sourceText: string,
  span: TextRange,
  sequenceIndex: number,
  sequenceCount: number,
  words: string[]
): AdviceFrame[] | undefined {
  if (words.length < 2) {
    return undefined;
  }
  const cursor = skipLeadingNoise(words);
  if (cursor >= words.length || !NEGATIVE_NOMINAL_LEADS.has(words[cursor])) {
    return undefined;
  }
  const objectText = words.slice(cursor + 1).join(" ");
  const argument = classifyArgument(objectText);
  if (argument.role === AdviceArgumentRole.Substance) {
    return [
      createFrame(
        sourceText,
        span,
        sequenceCount > 1 ? AdviceForce.Sequence : AdviceForce.Warning,
        "drink",
        "ingest",
        [argument],
        sequenceIndex,
        undefined,
        AdvicePolarity.Negate
      )
    ];
  }
  const objectWords = normalizeWords(objectText);
  if (objectWords.length === 1) {
    const verbLexeme = findVerbLexeme(objectWords[0]);
    if (verbLexeme) {
      return [
        createFrame(
          sourceText,
          span,
          sequenceCount > 1 ? AdviceForce.Sequence : AdviceForce.Warning,
          verbLexeme.lemma,
          verbLexeme.semanticClass,
          [],
          sequenceIndex,
          undefined,
          AdvicePolarity.Negate
        )
      ];
    }
  }
  return undefined;
}

function tryParseEllipticalEffectInstruction(
  sourceText: string,
  span: TextRange,
  context: AdviceParseContext,
  sequenceIndex: number,
  sequenceCount: number,
  words: string[]
): AdviceFrame[] | undefined {
  if (!words.length) {
    return undefined;
  }

  const prefix = parseLeadingClauseFeatures(words);
  if (!prefix || prefix.cursor >= words.length || prefix.polarity) {
    return undefined;
  }

  if (!prefix.modality || !WARNING_MODALITIES.has(prefix.modality)) {
    return undefined;
  }

  if (isKnownVerb(words[prefix.cursor]) || isRelationWord(words[prefix.cursor])) {
    return undefined;
  }

  const objectText = words.slice(prefix.cursor).join(" ");
  if (!objectText) {
    return undefined;
  }
  const concept = findExactConcept(objectText);
  if (!concept || !ELLIPTICAL_EFFECT_SEMANTIC_CLASSES.has(concept.semanticClass)) {
    return undefined;
  }

  return [
    createFrame(
      sourceText,
      span,
      deriveClauseForce(
        sequenceCount,
        context,
        "cause",
        "effect",
        undefined,
        prefix.modality
      ),
      "cause",
      "effect",
      [
        createArgument(
          mapSemanticClassToRole(concept.semanticClass),
          objectText,
          objectText,
          concept.conceptId, concept.i18n
        )
      ],
      sequenceIndex,
      undefined,
      undefined,
      prefix.modality
    )
  ];
}

function tryParseStyleInstruction(
  sourceText: string,
  span: TextRange,
  context: AdviceParseContext,
  sequenceIndex: number,
  sequenceCount: number,
  words: string[],
  head: LexToken | undefined
): AdviceFrame[] | undefined {
  const normalized = normalizeAdditionalInstructionKey(sourceText);
  if (!normalized) {
    return undefined;
  }
  const applicationHead = words.length > 1 && resolveMedicationInstructionAction(head?.canonical ?? words[0])?.code === "apply";
  const styleText = applicationHead ? words.slice(1).join(" ") : normalized;
  const lexeme = findNormalizedLexeme(styleText);
  if (
    !lexeme ||
    !STYLE_SEMANTIC_CLASSES.has(lexeme.semanticClass ?? "")
  ) {
    return undefined;
  }
  const concept = findContainedConcept(styleText);
  return [
    createFrame(
      sourceText,
      span,
      createDefaultForce(sequenceCount, sequenceIndex, context),
      context.defaultPredicate,
      "administration",
      [
        createArgument(
          mapSemanticClassToRole(lexeme.semanticClass),
          styleText,
          styleText,
          concept?.conceptId
        )
      ],
      sequenceIndex
    )
  ];
}

interface AdviceVerbArgumentParse {
  relation?: AdviceRelation;
  args: AdviceArgument[];
}

type AdviceVerbArgumentParser = (words: string[], lexeme?: AdviceLexemeEntry) => AdviceVerbArgumentParse;

const DEFAULT_ADVICE_VERB_ARGUMENT_PARSER: AdviceVerbArgumentParser = (remainderWords) => {
  const relation = remainderWords.length
    ? isRelationWord(remainderWords[0]) ?? resolveActionRelationSurface(remainderWords[0])
    : undefined;
  const objectText = remainderWords.slice(relation ? 1 : 0).join(" ");
  return { relation, args: objectText ? [classifyArgument(objectText)] : [] };
};

const PARTICLE_RELATION_ADVICE_VERB_ARGUMENT_PARSER: AdviceVerbArgumentParser = (remainderWords, lexeme) => {
  if (!remainderWords.length) {
    return DEFAULT_ADVICE_VERB_ARGUMENT_PARSER(remainderWords);
  }
  const particleRelation = lexeme?.parserRelation
    ? resolveAdviceRelationSurface(lexeme.parserRelation)
    : undefined;
  if (!particleRelation || isRelationWord(remainderWords[0]) !== particleRelation) {
    return DEFAULT_ADVICE_VERB_ARGUMENT_PARSER(remainderWords);
  }
  const args = [createArgument(AdviceArgumentRole.Theme, particleRelation, particleRelation)];
  let relation: AdviceRelation | undefined;
  if (remainderWords.length > 1) {
    const nextRelation = isRelationWord(remainderWords[1]);
    if (nextRelation) {
      relation = nextRelation;
      const tail = remainderWords.slice(2).join(" ");
      if (tail) args.push(classifyArgument(tail));
    } else {
      const tail = remainderWords.slice(1).join(" ");
      if (tail) args.push(classifyArgument(tail));
    }
  }
  return { relation, args };
};

const ADVICE_VERB_ARGUMENT_PARSERS: Record<string, AdviceVerbArgumentParser> = {
  default: DEFAULT_ADVICE_VERB_ARGUMENT_PARSER,
  "particle-relation": PARTICLE_RELATION_ADVICE_VERB_ARGUMENT_PARSER
};

function tryParseClauseInstruction(
  sourceText: string,
  span: TextRange,
  context: AdviceParseContext,
  sequenceIndex: number,
  sequenceCount: number,
  words: string[],
  tokens: readonly LexToken[],
  tokenOffset: number,
  tokenStart: number,
  tokenEnd: number
): AdviceFrame[] | undefined {
  if (!words.length) {
    return undefined;
  }
  const prefix = parseLeadingClauseFeatures(words);
  if (!prefix || prefix.cursor >= words.length) {
    return undefined;
  }

  const verbEntries: AdviceLexemeEntry[] = [];
  let remainderStart = prefix.cursor;
  while (remainderStart < words.length) {
    const verbEntry = findVerbLexeme(words[remainderStart]);
    if (!verbEntry) {
      break;
    }
    verbEntries.push(verbEntry);
    remainderStart += 1;
    if (
      remainderStart < words.length &&
      VERB_CONNECTOR_WORDS.has(words[remainderStart]) &&
      remainderStart + 1 < words.length &&
      isKnownVerb(words[remainderStart + 1])
    ) {
      remainderStart += 1;
      continue;
    }
    break;
  }

  if (!verbEntries.length) {
    return undefined;
  }

  const remainderWords = words.slice(remainderStart);
  const primaryVerb = verbEntries[0];
  const argumentParser = ADVICE_VERB_ARGUMENT_PARSERS[primaryVerb.parserProfile ?? "default"] ??
    DEFAULT_ADVICE_VERB_ARGUMENT_PARSER;
  const parsedArguments = argumentParser(remainderWords, primaryVerb);
  const relation = parsedArguments.relation;
  const args = parsedArguments.args;

  if (
    !args.length &&
    !relation &&
    ADMINISTRATION_PREDICATES.has(primaryVerb.lemma)
  ) {
    return undefined;
  }

  // The coordinated heads were already recognized above. Reuse the sequence
  // lexer's source offsets rather than assigning every head the whole clause.
  let heads: LexToken[] | undefined;
  if (verbEntries.length > 1) {
    heads = [];
    for (let index = tokenStart; index < tokenEnd; index++) {
      const token = tokens[index];
      if (tokenOffset + token.sourceStart < span.start || tokenOffset + token.sourceEnd > span.end) continue;
      if (findVerbLexeme(token.original) !== verbEntries[heads.length]) continue;
      heads.push(token);
      if (heads.length === verbEntries.length) break;
    }
    if (heads.length !== verbEntries.length) heads = undefined;
  }
  const frames: AdviceFrame[] = [];
  for (let index = 0; index < verbEntries.length; index += 1) {
    const verbEntry = verbEntries[index];
    const head = heads?.[index];
    const actionSpan = head ? {
      start: index === 0 ? span.start : tokenOffset + head.sourceStart,
      // Shared complements remain in every head's selected argument scope.
      end: args.length || relation ? span.end : tokenOffset + head.sourceEnd
    } : span;
    frames.push(
      createFrame(
        head ? sourceText.slice(actionSpan.start - span.start, actionSpan.end - span.start) : sourceText,
        actionSpan,
        deriveClauseForce(
          sequenceCount,
          context,
          verbEntry.lemma,
          verbEntry.semanticClass,
          prefix.polarity,
          prefix.modality
        ),
        verbEntry.lemma,
        verbEntry.semanticClass,
        args,
        sequenceIndex,
        relation,
        prefix.polarity,
        prefix.modality
      )
    );
    if (head && index > 0 && prefix.polarity === AdvicePolarity.Negate)
      frames[frames.length - 1].polaritySource = "shared";
  }

  if (
    frames.length === 1 &&
    frames[0].args.length === 1 &&
    Boolean(frames[0].args[0].conceptId &&
      EMBEDDED_AVOIDANCE_TRIGGER_CONCEPT_IDS.has(frames[0].args[0].conceptId as string))
  ) {
    const embedded = parseEmbeddedAvoidanceFrames(
      words,
      words.join(" "),
      sourceText,
      span,
      sequenceIndex,
      sequenceCount
    );
    if (embedded.length) {
      for (const frame of embedded) {
        frames.push(frame);
      }
    }
  }

  return frames;
}

function parseSequenceFrames(
  sourceText: string,
  span: TextRange,
  context: AdviceParseContext
): AdviceFrame[] {
  const tokens = lexInput(sourceText);
  const sequenceSegments = splitSequenceSegments(sourceText, span, tokens);
  if (!sequenceSegments.length) {
    return [];
  }
  const frames: AdviceFrame[] = [];
  let tokenCursor = 0;
  for (let index = 0; index < sequenceSegments.length; index++) {
    const segment = sequenceSegments[index];
    // Share HPSG-compatible lexical surfaces across competing advice rules;
    // never retain patient text beyond this local parse invocation.
    const start = segment.range.start - span.start, end = segment.range.end - span.start;
    while (tokenCursor < tokens.length && tokens[tokenCursor].sourceEnd <= start) tokenCursor++;
    const tokenStart = tokenCursor;
    while (tokenCursor < tokens.length && tokens[tokenCursor].sourceStart < end) tokenCursor++;
    const words = normalizeWords(segment.text, { tokens, start: tokenStart, end: tokenCursor });
    const parsed =
      tryParseRelationInstruction(segment.text, segment.range, context, index, sequenceSegments.length, words, tokens, span.start, tokenStart, tokenCursor) ??
      tryParseImplicitConceptInstruction(segment.text, segment.range, context, index, sequenceSegments.length, words, tokens, tokenStart, tokenCursor) ??
      tryParseStyleInstruction(segment.text, segment.range, context, index, sequenceSegments.length, words, tokens[tokenStart]) ??
      tryParseNegativeRelationInstruction(segment.text, segment.range, context, index, sequenceSegments.length, words) ??
      tryParseNoObjectInstruction(segment.text, segment.range, index, sequenceSegments.length, words) ??
      tryParseEllipticalEffectInstruction(
        segment.text,
        segment.range,
        context,
        index,
        sequenceSegments.length,
        words
      ) ??
      tryParseClauseInstruction(segment.text, segment.range, context, index, sequenceSegments.length, words, tokens, span.start, tokenStart, tokenCursor);
    if (!parsed) {
      return [];
    }
    for (const frame of parsed) {
      frames.push(frame);
    }
  }
  return frames;
}

function matchAdviceCodingRule(
  frames: readonly AdviceFrame[],
  normalizedText: string
): AdviceCodingRule | undefined {
  const rules = POSITIVE_ADVICE_WORDING.has(normalizedText) ? ADDITIONAL_INSTRUCTION_RULES :
    frames.length ? FRAME_ADVICE_RULES : UNBOUND_ADVICE_RULES;
  for (const rule of rules) {
    if (matchesAdviceMatcher(frames, normalizedText, rule.matcher)) {
      return rule;
    }
  }
  return undefined;
}

function cloneDefinitionCoding(
  coding: FhirCoding | undefined,
  i18n: Record<string, string> | undefined
): (FhirCoding & { i18n?: Record<string, string> }) | undefined {
  if (!coding?.code && !coding?.display && !coding?.system) {
    return undefined;
  }
  return {
    code: coding.code,
    display: coding.display,
    system: coding.system,
    i18n
  };
}

function shouldAllowFallbackText(sourceText: string, allowFreeTextFallback: boolean | undefined): boolean {
  return Boolean(allowFreeTextFallback && cleanFreeText(sourceText));
}

function localizedAdviceArgumentText(arg: AdviceArgument, locale: string): string | undefined {
  const localized = localizedValue(arg.i18n, locale);
  if (localized) return localized;
  const site = resolveBodySitePhrase(arg.text, undefined, { allowTerminalModifierInheritance: true });
  const siteText = localizedValue(site?.definition?.i18n, locale) ??
    localizedValue(site?.coding?.i18n, locale);
  if (siteText) return getAdviceLocaleAdapter(locale).siteArgument(siteText);
  return cleanFreeText(arg.text);
}

function joinAdviceArgumentTexts(args: AdviceArgument[], locale = "en"): string | undefined {
  const texts = args
    .map((arg) => localizedAdviceArgumentText(arg, locale))
    .filter((text): text is string => Boolean(text));
  return getAdviceLocaleAdapter(locale).joinArguments(texts);
}

function realizeSingleAdviceFrame(frame: AdviceFrame, locale = "en",
  typed?: { text?: string; argumentText: (argument: AdviceArgument) => string }): string | undefined {
  const adapter = getAdviceLocaleAdapter(locale);
  const argText = typed ? adapter.joinArguments(frame.args.map(typed.argumentText).filter(Boolean))
    : joinAdviceArgumentTexts(frame.args, locale);
  const modalityText = adapter.realizeModality(frame.modality);
  // A typed meal state supplies nominal context; terminology owns the
  // locale wording before the adapter receives the resolved relation.
  const activity = frame.args.length === 1 && frame.args[0].role === AdviceArgumentRole.Activity
    ? frame.args[0] : undefined;
  const relationText = localizeAdviceRelation(activity?.relation ?? frame.relation, locale,
    frame.args.some(arg => arg.role === AdviceArgumentRole.MealState) ? "complement" : undefined);
  const lexeme = findVerbLexeme(frame.predicate.lemma);
  const sharedAction = getMedicationInstructionAction(frame.predicate.lemma);
  const label = localizedValue(lexeme?.i18n, locale) ??
    localizedValue(frame.predicate.i18n, locale) ??
    localizedValue(sharedAction?.i18n, locale) ??
    frame.predicate.display ?? sharedAction?.display ?? frame.predicate.lemma;
  const object = frame.args.find(argument => !argument.relation &&
    (argument.role === AdviceArgumentRole.Object || argument.role === AdviceArgumentRole.Theme ||
      argument.role === AdviceArgumentRole.Substance));
  const predicate = selectedInstructionActionObjectHead(
    instructionActionDefinitionForRealization(frame), locale, label, object, adapter.locale) ?? label;
  const selectedLabel = localizedValue(frame.predicate.i18n, locale) ?? frame.predicate.display;
  const stockLabel = localizedValue(sharedAction?.i18n, locale) ?? sharedAction?.display;
  // The advice lexicon already supplies base forms. A selected stock Action
  // display also needs that base casing; caller-selected wording stays exact.
  const localizedPredicate = localizedValue(lexeme?.i18n, locale) === undefined && sharedAction && adapter.locale === "en" &&
    (selectedLabel === undefined || selectedLabel === stockLabel)
    ? predicate.charAt(0).toLowerCase() + predicate.slice(1) : predicate;
  return adapter.realize({
    frame,
    predicate: localizedPredicate,
    realizerProfile: lexeme?.realizerProfile ?? "default",
    argText,
    modalityText,
    relationText,
    typedText: typed?.text
  });
}

export function realizeAdviceFramesText(frames: readonly AdviceFrame[], locale = "en",
  typed?: { text?: string; argumentText: (argument: AdviceArgument) => string }): string | undefined {
  if (frames.length !== 1) return undefined;
  const realized = realizeSingleAdviceFrame(frames[0], locale, typed);
  return realized ? getAdviceLocaleAdapter(locale).finalize(realized) : undefined;
}

export function parseAdditionalInstructions(
  sourceText: string,
  span: TextRange,
  context?: AdviceParseContext
): ParsedAdditionalInstruction[] {
  const effectiveContext: AdviceParseContext = {
    defaultPredicate: context?.defaultPredicate ?? DEFAULT_INSTRUCTION_CONTEXT.defaultPredicate,
    defaultForce: context?.defaultForce ?? DEFAULT_INSTRUCTION_CONTEXT.defaultForce,
    allowFreeTextFallback:
      context?.allowFreeTextFallback ?? DEFAULT_INSTRUCTION_CONTEXT.allowFreeTextFallback
  };
  const instructions: ParsedAdditionalInstruction[] = [];
  const segments = splitInstructionSegments(sourceText, span);
  // Compound qualifier codes must be matched as a complete instruction. Mapping
  // each sentence independently would over-code partial source text, while the
  // normal per-segment path cannot see an exact multi-sentence matcher.
  if (segments.length > 1) {
    const cleanedSource = cleanFreeText(sourceText);
    const normalizedSource = normalizeAdditionalInstructionKey(cleanedSource);
    const compoundRule = normalizedSource
      ? matchAdviceCodingRule([], normalizedSource)
      : undefined;
    if (compoundRule) {
      return [{
        text: compoundRule.definition.text ?? cleanedSource,
        coding: cloneDefinitionCoding(compoundRule.definition.coding, compoundRule.definition.i18n),
        frames: []
      }];
    }
  }
  for (const segment of segments) {
    const cleanedText = cleanFreeText(segment.text);
    if (!cleanedText) {
      continue;
    }
    const normalizedText = normalizeAdditionalInstructionKey(cleanedText);
    const frames = parseSequenceFrames(segment.text, segment.range, effectiveContext);
    const rule = normalizedText
      ? matchAdviceCodingRule(frames, normalizedText)
      : undefined;
    if (frames.length || rule) {
      const realizedText = rule ? undefined : realizeAdviceFramesText(frames);
      instructions.push({
        text: rule?.definition.text ?? realizedText ?? cleanedText,
        coding: cloneDefinitionCoding(rule?.definition.coding, rule?.definition.i18n),
        frames
      });
      continue;
    }
    if (!shouldAllowFallbackText(cleanedText, effectiveContext.allowFreeTextFallback)) {
      continue;
    }
    instructions.push({
      text: cleanedText,
      frames: []
    });
  }
  return instructions;
}

/**
 * Match one already constructed instruction constituent against the advice
 * registry. Literal lexical entries and typed frame matchers share this owner;
 * no default predicate or second action parse is introduced.
 */
/** A bare negative head and its one translated Container form a whole
 * label only where both terms have wording in the same language. */
function localizedContainerWarning(frame: AdviceFrame, definition: AdditionalInstructionDefinition) {
  if (frame.polarity !== AdvicePolarity.Negate || frame.modality || frame.relation || frame.args.length !== 1 ||
      frame.predicate.semanticComponents?.length || !definition.i18n || !definition.coding?.code) return undefined;
  const object = frame.args[0], system = codingSystemWithSnomedDefault(definition.coding);
  if (!object.i18n || object.quantity || object.components?.length || object.relationAlternatives?.length ||
      system === undefined) return undefined;
  const rule = findRuleByCoding(system, definition.coding.code);
  const head = rule?.frames.length === 1 ? rule.frames[0] : undefined;
  if (!head || head.predicate.lemma !== frame.predicate.lemma || head.polarity !== frame.polarity ||
      head.modality || head.relation || head.args.length) return undefined;
  return composeLocalizedRecords([definition.i18n, object.i18n], (parts, locale) => joinLocalizedTokens(locale, parts));
}

type AdvicePartition = {
  instruction: CanonicalAdditionalInstructionExpr;
  wording: "retained" | "registered" | { frame: AdviceFrame };
};

/** Select the exact supporting occurrences without asking how they display.
 * Neither a coded body nor a rendered phrase can claim an uncovered sibling. */
export function selectAdviceInstructionPartitions(
  selected: CanonicalAdditionalInstructionExpr, sourceLocale = "en",
  scopedFrames: readonly AdviceFrame[] | undefined = selected.frames
): AdvicePartition[] {
  const retain = (): AdvicePartition[] => [{ instruction: selected, wording: "retained" }];
  if (selected.coding?.code || !selected.frames?.length || !scopedFrames?.length) return retain();
  const supportingOccurrences: AdviceFrame[][] = [];
  const definitions = matchComposedAdviceCodings(scopedFrames, sourceLocale, supportingOccurrences);
  if (!definitions.length) return retain();
  const coded: AdvicePartition[] = [];
  const covered = new Set<AdviceFrame>();
  for (let definitionIndex = 0; definitionIndex < definitions.length; definitionIndex++) {
    const definition = definitions[definitionIndex];
    if (!definition.coding?.code) continue;
    const supporting = supportingOccurrences[definitionIndex], frames: AdviceFrame[] = [];
    for (let index = 0; index < selected.frames.length; index++)
      if (supporting.indexOf(scopedFrames[index]) >= 0) frames.push(selected.frames[index]);
    if (!frames.length) continue;
    const retainSelectedWording = frames.length === selected.frames.length &&
      adviceTemplateRepresentedActions(frames, definition.coding, sourceLocale).length !== frames.length;
    const completeMember = frames.length === 1 && selected.frames.length > 1 &&
      frames[0].args.some(arg => arg.role === AdviceArgumentRole.Container && !arg.relation) &&
      !adviceTemplateRepresentedActions(frames, definition.coding, sourceLocale).length;
    const labels = completeMember ? localizedContainerWarning(frames[0], definition)
      : !retainSelectedWording ? definition.i18n : undefined;
    const registered = !completeMember && !retainSelectedWording ? definition.text : undefined;
    coded.push({
      instruction: { ...selected, frames,
        text: completeMember ? frames[0].sourceText : registered ?? selected.text,
        i18n: labels ? completeMember ? { ...labels, ...selected.i18n } : { ...selected.i18n, ...labels } : selected.i18n,
        coding: { ...definition.coding, i18n: definition.i18n ? { ...definition.i18n } : undefined } },
      wording: completeMember ? { frame: frames[0] } : registered !== undefined ? "registered" : "retained"
    });
    for (const frame of frames) covered.add(frame);
  }
  if (!coded.length) return retain();
  if (coded.length === 1 && covered.size === selected.frames.length) return coded;
  const result: AdvicePartition[] = [];
  for (const frame of selected.frames) {
    if (covered.has(frame)) {
      for (const row of coded) if (row.instruction.frames![0] === frame) result.push(row);
    } else result.push({ instruction: { ...selected, coding: undefined, text: frame.sourceText, frames: [frame] },
      wording: { frame } });
  }
  return result;
}

/** Materialize the authored or generated labels for a selected output. */
export function partitionSelectedAdviceInstruction(
  selected: CanonicalAdditionalInstructionExpr, sourceLocale = "en",
  scopedFrames: readonly AdviceFrame[] | undefined = selected.frames,
  realize: (frame: AdviceFrame) => string = frame => realizeAdviceFramesText([frame], "en") ?? frame.sourceText
): CanonicalAdditionalInstructionExpr[] {
  return selectAdviceInstructionPartitions(selected, sourceLocale, scopedFrames).map(({ instruction, wording }) =>
    typeof wording === "string" ? instruction : { ...instruction, text: realize(wording.frame) });
}

export function planAdditionalInstructionFromFrames(
  sourceText: string, frames: readonly AdviceFrame[],
  /** Stock Event callers supply their own uncoded wording. */
  uncodedText?: string
): { instruction: ParsedAdditionalInstruction; realizeSelectedAdvice: boolean; hasRegisteredRule: boolean } {
  const text = cleanFreeText(sourceText);
  const normalized = normalizeAdditionalInstructionKey(text);
  // A flat registered template cannot erase a selected relation alternative.
  // Whole registered relation-choice entries are selected by their own typed matcher.
  const rule = normalized && !frames.some(frame => frame.args.some(argument => argument.relationAlternatives?.length))
    ? matchAdviceCodingRule(frames, normalized) : undefined;
  // A lexical style can share its coding with a complete imperative.
  // Only the selected head supplies the verb. A template for a different
  // predicate licenses the modifier code but none of its command wording.
  const frame = frames.length === 1 ? frames[0] : undefined;
  const style = frame?.args.length === 1 ? frame.args[0] : undefined;
  if (rule?.wordingIncludesPredicate && rule.frames.length === 1 && frame && style?.role === AdviceArgumentRole.Manner &&
      style.span && style.coding?.code && rule.definition.coding?.code === style.coding.code &&
      codingSystemWithSnomedDefault(style.coding) === codingSystemWithSnomedDefault(rule.definition.coding) &&
      rule.frames[0].predicate.lemma !== frame.predicate.lemma) {
    const i18n = composeLocalizedRecords([frame.predicate.i18n, style.i18n],
      (parts, locale) => joinLocalizedTokens(locale, parts));
    return { instruction: { text, i18n, coding: style.coding, frames: frames.slice() },
      realizeSelectedAdvice: true, hasRegisteredRule: true };
  }
  const literal = rule?.definition.text ?? (!rule ? uncodedText : undefined);
  return { instruction: { text: literal ?? text,
    coding: cloneDefinitionCoding(rule?.definition.coding, rule?.definition.i18n), frames: frames.slice() },
    realizeSelectedAdvice: literal === undefined && frames.length === 1, hasRegisteredRule: rule !== undefined };
}

export function selectAdditionalInstructionFromFrames(
  sourceText: string, frames: readonly AdviceFrame[], uncodedText?: string
): ParsedAdditionalInstruction {
  const { instruction, realizeSelectedAdvice } = planAdditionalInstructionFromFrames(sourceText, frames, uncodedText);
  return realizeSelectedAdvice
    ? { ...instruction, text: realizeAdviceFramesText(frames) ?? instruction.text } : instruction;
}

/** Complete registered wording permits only the existing presentation variants.
 * This proves stock lexical ownership, never equality of rendered instructions. */
export function isStockAdditionalInstructionWording(
  text: string | undefined,
  definition: AdditionalInstructionDefinition
): boolean {
  const normalize = (value: string | undefined) => value?.trim().replace(/[.!?]+$/u, "")
    .replace(/,/gu, ";").toLowerCase();
  const wording = normalize(text);
  return !wording || wording === normalize(definition.text) || wording === normalize(definition.coding?.display);
}

function matchesSelectedRelationAlternative(
  selected: SelectedAdviceRelationAlternative,
  matcher: AdviceRelationAlternativeMatcher
): boolean {
  if (selected.relations.length !== matcher.relations.length ||
      selected.polarity !== matcher.polarity ||
      matcher.predicateSemanticClasses.indexOf(selected.predicateSemanticClass) < 0 ||
      matcher.eventTimings.indexOf(selected.event) < 0 ||
      matcher.modality === null && selected.modality !== undefined ||
      matcher.argument.role && selected.argument.role !== matcher.argument.role ||
      !selected.argument.conceptId ||
      matcher.argument.conceptIds.indexOf(selected.argument.conceptId) < 0) return false;
  for (const relation of matcher.relations)
    if (selected.relations.indexOf(relation) < 0) return false;
  return true;
}

/** Lower an HPSG-selected shared-nominal relation alternative to registered
 * advice. No source text is accepted: relation order and surface aliases cannot
 * decide this meaning. Exact wording aliases remain lexical entries for the
 * separate standalone additional-instruction API. */
export function resolveSelectedRelationAlternativeInstruction(
  selected: SelectedAdviceRelationAlternative,
  selectedAction?: MedicationInstructionActionDefinition
): ParsedAdditionalInstruction | undefined {
  if (selectedAction && selectedAction !== getMedicationInstructionAction(selectedAction.code)) return undefined;
  const rules = selected.argument.conceptId &&
    RELATION_ALTERNATIVE_ADVICE_BY_CONCEPT.get(selected.argument.conceptId);
  if (!rules) return undefined;
  for (const rule of rules) {
    if (!matchesSelectedRelationAlternative(selected, rule.relationAlternative!)) continue;
    // The selected relation choice supplies timing. Its actual action's
    // route capability decides whether the registered oral wording applies.
    const wording = rule.relationAlternativeWording &&
      selectedAction?.verbRouteHint !== RouteCode["Oral route"]
      ? rule.relationAlternativeWording : rule.definition;
    const instruction: ParsedAdditionalInstruction = {
      text: wording.text,
      coding: cloneDefinitionCoding(rule.definition.coding, wording.i18n),
      frames: []
    };
    if (wording !== rule.definition) instruction.i18n = wording.i18n;
    return instruction;
  }
  return undefined;
}

/** Exact registered advice remains one lexical constituent before a generic
 * action frame can split its nominal or relation-shaped words. */
export function resolveRegisteredAdditionalInstruction(
  sourceText: string,
  span: TextRange,
  selectedAction: MedicationInstructionActionDefinition | undefined
): ParsedAdditionalInstruction | undefined {
  // Templates describe stock actions. A caller-selected definition retains
  // its own predicate and arguments even when its surface completes stock advice.
  if (selectedAction && selectedAction !== getMedicationInstructionAction(selectedAction.code)) return undefined;
  const rule = REGISTERED_ADVICE_BY_TEXT.get(normalizeAdditionalInstructionKey(cleanFreeText(sourceText)));
  // A complete registered literal needs no synthetic action. A template still
  // requires the selected stock head before it can supply predicate/arguments.
  return rule && (selectedAction || !rule.frames.length) ? {
    text: rule.definition.text ?? sourceText,
    coding: cloneDefinitionCoding(rule.definition.coding, rule.definition.i18n),
    ...(rule.relationAlternative && !rule.frames.length ? { attachment: "administration" as const } : {}),
    frames: instantiateTemplateFrames(rule.frames, sourceText, span)
  } : undefined;
}

/** The lexical row already resolved this registered alternative; its
 * coding names the same declaration as the composed shared Event. */
export function registeredRelationAlternativeCoding(coding?: { system?: string; code?: string }): boolean {
  return !!(coding?.system && coding.code && findRuleByCoding(coding.system, coding.code)?.relationAlternative);
}

export function findAdditionalInstructionDefinitionByCoding(
  system: string,
  code: string
): AdditionalInstructionDefinition | undefined {
  return findRuleByCoding(system, code)?.definition;
}

/** Select known advice meaning without reducing the original wire coding list. */
export function selectAdditionalInstructionCoding<T extends { system?: string; code?: string }>(
  codings: readonly T[] | undefined
): T | undefined {
  if (!codings?.length) return undefined;
  if (codings.length === 1) return codings[0].code ? codings[0] : undefined;
  let fallback: T | undefined;
  for (const coding of codings) {
    if (!coding.code) continue;
    fallback ??= coding;
    const system = codingSystemWithSnomedDefault(coding);
    if (system && findRuleByCoding(system, coding.code)) return coding;
  }
  return fallback;
}

export const __test__: {
  createDefinitionFromSource(source: {
    system?: string;
    code: string;
    display: string;
    text: string;
    thai: string;
  }): AdditionalInstructionDefinition;
} = {
  createDefinitionFromSource
};

/** Keep authored wording when the selected advice identity has no display. */
export function additionalInstructionFallbackText(
  concept: { text?: string; coding?: readonly { display?: string }[] },
  selectedCoding: { display?: string } | undefined
): string | undefined {
  return concept.text ?? (!selectedCoding?.display
    ? concept.coding?.find(coding => coding.display)?.display : undefined);
}

export function buildAdditionalInstructionFramesFromCoding(
  system: string,
  code: string,
  sourceText?: string,
  span?: TextRange
): AdviceFrame[] | undefined {
  const rule = findRuleByCoding(system, code);
  if (!rule) {
    return undefined;
  }
  const resolvedText = sourceText ?? rule.definition.text ?? rule.definition.coding?.display ?? "";
  const resolvedSpan = span ?? { start: 0, end: resolvedText.length };
  return instantiateTemplateFrames(rule.frames, resolvedText, resolvedSpan);
}
