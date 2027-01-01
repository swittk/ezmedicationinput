import { getPrimitiveTranslation } from "./fhir-translations";
import source from "./instruction-concept-terminology.json";
import { cloneLocaleAliases, flattenLocaleAliases, localizedValue } from "./localization";
import { registeredNominalLabel } from "./locale-realization";
import { cloneStructuredValue } from "./stable-structure";
import {
  AdviceArgument,
  AdviceArgumentRole,
  AdviceRelation,
  FhirCoding,
  MedicationInstructionConceptDefinition,
  MedicationInstructionConceptInput,
  ParseOptions
} from "./types";

export const MEDICATION_INSTRUCTION_CONCEPT_SYSTEM = source.system;

export function isAuthoredMeasuredTime(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Time && (argument.relation === AdviceRelation.After || argument.relation === AdviceRelation.Before) &&
    argument.quantity !== undefined && argument.conceptId === undefined &&
    argument.normalized === undefined && argument.text.length > 0;
}

/** Both resolved and unresolved relative instruction times remain review-only. */
export function isFirstAdministrationReference(argument: AdviceArgument): boolean {
  return argument.role === AdviceArgumentRole.Time &&
    (argument.conceptId === "after-first-administration" || argument.relation === AdviceRelation.After && isAuthoredMeasuredTime(argument));
}

export function isMedicationDosageFormConcept(conceptId: string | undefined): boolean {
  return conceptId === "medication-tablet" || conceptId === "medication-capsule";
}

export interface MedicationInstructionConceptCodeSystem {
  resourceType: "CodeSystem";
  url: string;
  name: string;
  title: string;
  status: "active";
  experimental: boolean;
  caseSensitive: boolean;
  content: "complete";
  concept: Array<{
    code: string;
    display: string;
    designation?: Array<{ language: string; value: string }>;
  }>;
}

interface ConceptSource {
  localInstructionObject?: true;
  adverbial?: true;
  finding?: true;
  code: string;
  role: AdviceArgumentRole;
  conditionEvent?: true;
  measuredActivity?: true;
  authoredWording?: true;
  administrationSiteReference?: true;
  impliedArgument?: MedicationInstructionConceptDefinition["impliedArgument"];
  display: string;
  i18n?: Record<string, string>;
  aliases?: string[];
  verbalAliases?: MedicationInstructionConceptDefinition["verbalAliases"];
  localeAliases?: Record<string, string[]>;
  coding?: FhirCoding;
  externalCodings?: FhirCoding[];
  components?: MedicationInstructionConceptDefinition["components"];
}

const DEFAULT_CONCEPTS = (source.concepts as ConceptSource[]).map(normalizeDefinition);
const DEFAULT_BY_CODE = new Map<string, MedicationInstructionConceptDefinition>();
const DEFAULT_BY_CODING = new Map<string, Map<string, MedicationInstructionConceptDefinition>>();
const DEFAULT_BY_ALIAS = new Map<string, MedicationInstructionConceptDefinition[]>();
const DEFAULT_SPAN_BY_LEAD = new Map<string, number>();
const DEFAULT_SPAN_BY_END = new Map<string, number>();
let DEFAULT_NOMINAL_PARTS = 1;

for (const definition of DEFAULT_CONCEPTS) {
  DEFAULT_BY_CODE.set(definition.code, definition);
  for (const coding of [definition.coding, ...(definition.externalCodings ?? [])]) {
    if (!coding?.system || !coding.code) continue;
    let codes = DEFAULT_BY_CODING.get(coding.system);
    if (!codes) DEFAULT_BY_CODING.set(coding.system, codes = new Map());
    if (!codes.has(coding.code)) codes.set(coding.code, definition);
  }
  for (const alias of [
    definition.code, definition.display, ...(definition.aliases ?? []),
    ...flattenLocaleAliases(definition.localeAliases)
  ]) {
    const normalized = normalizeConceptSurface(alias);
    const existing = DEFAULT_BY_ALIAS.get(normalized);
    if (normalized && existing) {
      // Preserve declaration precedence within each role. A selected valence
      // may choose another declared sense without recoding the first one.
      if (!existing.some(item => item.role === definition.role)) existing.push(definition);
    } else if (normalized) {
      DEFAULT_BY_ALIAS.set(normalized, [definition]);
      const words = normalized.split(" ");
      DEFAULT_NOMINAL_PARTS = Math.max(DEFAULT_NOMINAL_PARTS, words.length);
      DEFAULT_SPAN_BY_LEAD.set(words[0], Math.max(DEFAULT_SPAN_BY_LEAD.get(words[0]) ?? 1, words.length));
      const last = words[words.length - 1];
      DEFAULT_SPAN_BY_END.set(last, Math.max(DEFAULT_SPAN_BY_END.get(last) ?? 1, words.length));
    }
  }
}

export function normalizeConceptSurface(value: string): string {
  return value.trim().toLowerCase().replace(/[{}]/g, " ").replace(/\s+/g, " ").trim();
}

interface ConfiguredConceptIndex {
  byAlias: Map<string, string>;
  byLead: Map<string, number>;
  byEnd: Map<string, number>;
  longest: number;
}

const configuredConcepts = new WeakMap<NonNullable<ParseOptions["instructionConceptMap"]>, ConfiguredConceptIndex>();

/** Share the same normalized aliases across bounds and exact selection.
 * The first configured surface retains precedence when aliases overlap. */
function configuredConceptIndex(map: NonNullable<ParseOptions["instructionConceptMap"]>): ConfiguredConceptIndex {
  const cached = configuredConcepts.get(map);
  if (cached) return cached;
  const byAlias = new Map<string, string>();
  const byLead = new Map<string, number>();
  const byEnd = new Map<string, number>();
  let longest = 1;
  for (const surface of Object.keys(map)) {
    const input = map[surface];
    for (const alias of [surface, input.code ?? "", ...(input.aliases ?? []),
      ...flattenLocaleAliases(input.localeAliases)]) {
      const value = normalizeConceptSurface(alias);
      if (byAlias.has(value)) continue;
      byAlias.set(value, surface);
      const words = value.split(" ");
      const last = words[words.length - 1];
      longest = Math.max(longest, words.length);
      byLead.set(words[0], Math.max(byLead.get(words[0]) ?? 1, words.length));
      byEnd.set(last, Math.max(byEnd.get(last) ?? 1, words.length));
    }
  }
  const index = { byAlias, byLead, byEnd, longest };
  configuredConcepts.set(map, index);
  return index;
}

/** Bound complete nominal arbitration by the same registered surfaces as exact lookup. */
export function medicationInstructionConceptSpanLimit(
  anchor: string | undefined, options?: ParseOptions, edge: "start" | "end" = "start"
): number {
  const spans = edge === "start" ? DEFAULT_SPAN_BY_LEAD : DEFAULT_SPAN_BY_END;
  const limit = anchor === undefined ? DEFAULT_NOMINAL_PARTS : spans.get(anchor) ?? 1;
  const map = options?.instructionConceptMap;
  if (!map) return limit;
  const index = configuredConceptIndex(map);
  return Math.max(limit, anchor === undefined ? index.longest :
    (edge === "start" ? index.byLead : index.byEnd).get(anchor) ?? 1);
}

function cloneCoding(coding: FhirCoding | undefined): FhirCoding | undefined {
  if (!coding) return undefined;
  const copy = Object.assign({}, coding);
  copy.extension = cloneStructuredValue(coding.extension);
  copy._code = cloneStructuredValue(coding._code);
  copy._userSelected = cloneStructuredValue(coding._userSelected);
  copy._display = cloneStructuredValue(coding._display);
  copy.i18n = coding.i18n ? { ...coding.i18n } : undefined;
  return copy;
}

// The bundled catalog has a closed Coding schema. Copy its known fields
// directly; caller-supplied codings retain all metadata through cloneCoding.
function cloneCatalogCoding(coding: FhirCoding | undefined): FhirCoding | undefined {
  return coding ? {
    system: coding.system,
    version: coding.version,
    code: coding.code,
    display: coding.display,
    extension: coding.extension?.map(extension => ({ ...extension })),
    _display: coding._display ? { ...coding._display } : undefined,
    i18n: coding.i18n ? { ...coding.i18n } : undefined
  } : undefined;
}

function cloneCatalogComponents(
  components: MedicationInstructionConceptDefinition["components"]
): MedicationInstructionConceptDefinition["components"] {
  return components?.map(component => ({
    role: component.role, text: component.text,
    ...(component.coding ? { coding: cloneCatalogCoding(component.coding) } : {})
  }));
}

export function cloneMedicationInstructionConceptComponents(
  components: MedicationInstructionConceptDefinition["components"]
): MedicationInstructionConceptDefinition["components"] {
  return components?.map(component => ({
    role: component.role, text: component.text,
    ...(component.coding ? { coding: cloneCoding(component.coding) } : {}),
    ...(component.sourceId !== undefined ? { sourceId: component.sourceId } : {}),
    ...(component.sourceExtensions ? { sourceExtensions: component.sourceExtensions } : {})
  }));
}

function normalizeDefinition(sourceDefinition: ConceptSource): MedicationInstructionConceptDefinition {
  return {
    code: sourceDefinition.code,
    role: sourceDefinition.role,
    localInstructionObject: sourceDefinition.localInstructionObject,
    adverbial: sourceDefinition.adverbial,
    finding: sourceDefinition.finding,
    conditionEvent: sourceDefinition.conditionEvent,
    measuredActivity: sourceDefinition.measuredActivity,
    authoredWording: sourceDefinition.authoredWording,
    administrationSiteReference: sourceDefinition.administrationSiteReference,
    impliedArgument: sourceDefinition.impliedArgument ? { ...sourceDefinition.impliedArgument } : undefined,
    display: sourceDefinition.display,
    i18n: sourceDefinition.i18n ? { ...sourceDefinition.i18n } : undefined,
    aliases: sourceDefinition.aliases ? [...sourceDefinition.aliases] : undefined,
    verbalAliases: sourceDefinition.verbalAliases?.map(normalizeConceptSurface),
    localeAliases: cloneLocaleAliases(sourceDefinition.localeAliases),
    coding: cloneCatalogCoding(sourceDefinition.coding),
    components: cloneCatalogComponents(sourceDefinition.components),
    externalCodings: sourceDefinition.externalCodings?.map((coding) => cloneCatalogCoding(coding)!)
  };
}

function normalizeCustomDefinition(
  surface: string,
  input: MedicationInstructionConceptInput
): MedicationInstructionConceptDefinition {
  const normalizedSurface = normalizeConceptSurface(surface);
  return {
    code: input.code?.trim() || normalizedSurface.replace(/\s+/g, "-"),
    role: input.role ?? AdviceArgumentRole.Free,
    localInstructionObject: input.localInstructionObject,
    adverbial: input.adverbial,
    finding: input.finding,
    conditionEvent: input.conditionEvent,
    measuredActivity: input.measuredActivity,
    administrationSiteReference: input.administrationSiteReference,
    impliedArgument: input.impliedArgument ? { ...input.impliedArgument } : undefined,
    display: input.display?.trim() || surface.trim() || normalizedSurface,
    i18n: input.i18n ? { ...input.i18n } : undefined,
    aliases: Array.from(new Set([surface, ...(input.aliases ?? [])])),
    verbalAliases: input.verbalAliases?.map(normalizeConceptSurface),
    localeAliases: cloneLocaleAliases(input.localeAliases),
    coding: cloneCoding(input.coding),
    components: cloneMedicationInstructionConceptComponents(input.components),
    externalCodings: input.externalCodings?.map((coding) => cloneCoding(coding)!)
  };
}

function customDefinitionForSurface(
  surface: string,
  options?: ParseOptions
): MedicationInstructionConceptDefinition | undefined {
  const map = options?.instructionConceptMap;
  if (!map) return undefined;
  const configured = configuredConceptIndex(map).byAlias.get(normalizeConceptSurface(surface));
  return configured === undefined ? undefined : normalizeCustomDefinition(configured, map[configured]);
}

/** Dictionary definitions are immutable by caller contract. Repeated
 * lexical resolution must not recursively clone the same vocabulary tree.
 * Explicit frame construction still copies only the fields it later edits. */
export function resolveMedicationInstructionConcept(
  surface: string,
  options?: ParseOptions,
  selectedRole?: AdviceArgumentRole
): MedicationInstructionConceptDefinition | undefined {
  const custom = customDefinitionForSurface(surface, options);
  if (custom) return custom;
  const definitions = DEFAULT_BY_ALIAS.get(normalizeConceptSurface(surface));
  return (selectedRole && definitions?.find(definition => definition.role === selectedRole)) || definitions?.[0];
}

/** Lab and vital-sign names ("INR", "BP") keep their capitals beside ordinary words. */
export function lowerWords(value: string): string {
  return value.replace(/[^\s/,-]+/gu, word => /^[A-Z][A-Z0-9]{1,4}$/u.test(word) ? word : word.toLowerCase());
}

export function argumentFromConceptDefinition(
  definition: MedicationInstructionConceptDefinition,
  sourceText: string
): AdviceArgument {
  const codings = medicationInstructionConceptCodings(definition);
  return {
    role: definition.role,
    text: sourceText,
    normalized: definition.display,
    conceptId: definition.code,
    // A caller can reuse a stock code, which alone would select the stock meaning.
    ...(definition.measuredActivity && DEFAULT_BY_CODE.get(definition.code) !== definition ? { measuredActivity: true as const } : {}),
    ...(definition.components?.length ? { components: cloneMedicationInstructionConceptComponents(definition.components) } : {}),
    coding: codings[0],
    codings,
    i18n: { en: definition.authoredWording && /^[\x20-\x7E]+$/.test(sourceText.trim())
      ? lowerWords(sourceText.trim()) : definition.display, ...(definition.i18n ?? {}) }
  };
}

export function getMedicationInstructionConcept(
  code: string, system?: string
): MedicationInstructionConceptDefinition | undefined {
  const definition = !system || system === MEDICATION_INSTRUCTION_CONCEPT_SYSTEM
    ? DEFAULT_BY_CODE.get(code)
    : DEFAULT_BY_CODING.get(system)?.get(code);
  return definition;
}

export function listMedicationInstructionConcepts(): MedicationInstructionConceptDefinition[] {
  return DEFAULT_CONCEPTS;
}

/** The public CodeSystem is freshly returned, but its published concepts
 * require only one source-definition walk and one designation walk each.
 * This avoids filter->map and map->filter intermediary arrays per call. */
export function buildMedicationInstructionConceptCodeSystem(): MedicationInstructionConceptCodeSystem {
  const concepts: MedicationInstructionConceptCodeSystem["concept"] = [];
  for (const definition of DEFAULT_CONCEPTS) {
    // An explicit local whole-phrase code remains part of this CodeSystem
    // even when its standard-coded constituents are also available.
    if (definition.coding?.system !== MEDICATION_INSTRUCTION_CONCEPT_SYSTEM &&
        (definition.coding || definition.externalCodings?.length || definition.components?.length)) continue;
    const designations: NonNullable<MedicationInstructionConceptCodeSystem["concept"]>[number]["designation"] = [];
    const translations = definition.i18n;
    if (translations) for (const language in translations) {
      if (!Object.prototype.hasOwnProperty.call(translations, language)) continue;
      const value = translations[language];
      if (value) designations.push({ language, value });
    }
    concepts.push({ code: definition.code, display: definition.display, designation: designations });
  }
  return {
    resourceType: "CodeSystem",
    url: MEDICATION_INSTRUCTION_CONCEPT_SYSTEM,
    name: "MedicationInstructionConcept",
    title: "Medication Instruction Concept",
    status: "active",
    experimental: false,
    caseSensitive: true,
    content: "complete",
    concept: concepts
  };
}

export function medicationInstructionConceptCodings(
  definition: MedicationInstructionConceptDefinition
): FhirCoding[] {
  if (definition.coding) return [
    cloneCoding(definition.coding)!,
    ...(definition.externalCodings ?? []).map((coding) => cloneCoding(coding)!)
  ];
  if (definition.externalCodings?.length) {
    return definition.externalCodings.map((coding) => cloneCoding(coding)!);
  }
  if (definition.components?.length) return [];
  return [{
    system: MEDICATION_INSTRUCTION_CONCEPT_SYSTEM,
    code: definition.code,
    display: definition.display,
    i18n: definition.i18n ? { ...definition.i18n } : undefined
  }];
}

/** The selected Coding owns concept identity; a text match cannot replace an independent code. */
export function instructionConceptDefinitionForWording(
  text: string | undefined, coding: Pick<FhirCoding, "code" | "system"> | undefined
): MedicationInstructionConceptDefinition | undefined {
  const authored = text ? resolveMedicationInstructionConcept(text) : undefined;
  const definition = coding?.code ? getMedicationInstructionConcept(coding.code, coding.system) : authored;
  if (!text || authored?.code === definition?.code) return definition;
  // An external result can omit what was used up or completed. Only the
  // registered wording above or the concept's own display licenses that detail.
  const normalized = normalizeConceptSurface(text);
  if (definition?.coding?.display && normalizeConceptSurface(definition.coding.display) === normalized ||
      definition?.role !== AdviceArgumentRole.Result &&
      definition?.externalCodings?.some(item => item.display && normalizeConceptSurface(item.display) === normalized))
    return definition;
  return undefined;
}

/** A translated Coding display covers only its complete label. */
export function codingDisplayCoversWording(text: string | undefined, coding: FhirCoding | undefined): boolean {
  return !text || coding?.display !== undefined &&
    normalizeConceptSurface(text) === normalizeConceptSurface(coding.display);
}

/** Keep a selected qualifier while translating only registered whole-concept labels. */
export function localizedInstructionConceptText(
  value: { text?: string; coding?: FhirCoding; i18n?: Record<string, string> },
  locale: string
): string | undefined {
  const translated = localizedValue(value.i18n, locale);
  if (translated !== undefined) return translated;
  const text = value.text?.trim();
  if (codingDisplayCoversWording(text, value.coding)) {
    const codingTranslation = localizedValue(value.coding?.i18n, locale) ??
      getPrimitiveTranslation(value.coding?._display, locale);
    if (codingTranslation !== undefined) return codingTranslation;
  }
  const definition = instructionConceptDefinitionForWording(text, value.coding);
  // The external Coding may be broader than a lexical activity that
  // maps to it. Only the lexical form licenses its narrower translation.
  const stock = definition?.coding;
  if (stock?.display && stock.i18n && (!text || normalizeConceptSurface(stock.display) === normalizeConceptSurface(text)))
    return localizedValue(stock.i18n, locale) ?? stock.display;
  return localizedValue(definition?.i18n, locale) ?? definition?.display ?? registeredNominalLabel(text, locale) ?? text;
}

const STARTING_DOSE_PHRASES: { concept: NonNullable<ReturnType<typeof getMedicationInstructionConcept>>; text: string }[] = [];
for (const code of ["dose_at_start", "initial_dose", "loading_dose"]) {
  const concept = getMedicationInstructionConcept(code)!;
  for (const text of [...concept.aliases ?? [], ...concept.localeAliases?.th ?? []]) STARTING_DOSE_PHRASES.push({ concept, text });
}
STARTING_DOSE_PHRASES.sort((left, right) => right.text.length - left.text.length);

/** "initially", "as a loading dose": which dose of a course the words at this position name. */
export function startingDosePhraseAt(source: string, start: number) {
  for (const { concept, text } of STARTING_DOSE_PHRASES)
    if (source.slice(start, start + text.length).toLowerCase() === text) return { concept, end: start + text.length };
  return undefined;
}
