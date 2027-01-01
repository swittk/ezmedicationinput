import source from "./symptom-terminology.json";
import { FhirCoding, SymptomDefinition, PrnReasonLookupRequest, PrnReasonSelection } from "./types";
import { normalizeLoosePhraseKey } from "./utils/text";
import { arrayIncludes } from "./utils/array";

interface SymptomSource {
  names: string[];
  /** Declared predicates remain parser aliases but do not fill a noun slot. */
  conditionAliases?: readonly string[];
  definition: SymptomDefinition;
}

export interface SymptomDictionaryEntry {
  canonical: string;
  definition: SymptomDefinition;
  terms: string[];
}

const DEFAULT_SYMPTOM_SOURCE = source.symptoms as SymptomSource[];
export const persistenceQualifierText = source.conditionQualifiers.persists;

export function normalizeSymptomKey(value: string): string {
  return normalizeLoosePhraseKey(value);
}

function cloneCoding(coding: FhirCoding | undefined): FhirCoding | undefined {
  return coding ? {
    ...coding,
    extension: coding.extension?.map((extension) => ({ ...extension })),
    _display: coding._display ? { ...coding._display } : undefined,
    i18n: coding.i18n ? { ...coding.i18n } : undefined
  } : undefined;
}

function cloneDefinition(definition: SymptomDefinition): SymptomDefinition {
  return {
    coding: cloneCoding(definition.coding),
    text: definition.text,
    aliases: definition.aliases ? [...definition.aliases] : undefined,
    i18n: definition.i18n ? { ...definition.i18n } : undefined,
    conditionI18n: definition.conditionI18n ? { ...definition.conditionI18n } : undefined
  };
}

/** The lexical declaration, rather than a surface grammar guess, separates
 * proposition-only names from labels that also serve as ordinary nouns. */
export function conditionOnlySymptomKeys(
  definition: SymptomDefinition, conditionAliases: readonly string[] = []
): Set<string> {
  const keys = new Set<string>(conditionAliases.map(normalizeSymptomKey));
  for (const locale in definition.conditionI18n ?? {}) {
    const label = definition.conditionI18n?.[locale];
    if (label) keys.add(normalizeSymptomKey(label));
  }
  const nominal = definition.text ?? definition.coding?.display;
  if (nominal) keys.delete(normalizeSymptomKey(nominal));
  for (const locale in definition.i18n ?? {}) {
    const label = definition.i18n?.[locale];
    if (label) keys.delete(normalizeSymptomKey(label));
  }
  return keys;
}

// A condition proposition can identify a symptom during parsing, but it
// cannot be inserted as the noun phrase after a PRN preposition.
export const DEFAULT_NOMINAL_SYMPTOMS: Record<string, SymptomDefinition> = {};

export const DEFAULT_SYMPTOM_ENTRIES: SymptomDictionaryEntry[] =
  DEFAULT_SYMPTOM_SOURCE.map((symptom) => {
    const canonicalTerm =
      symptom.definition.text ?? symptom.definition.coding?.display ?? symptom.names[0];
    const terms: string[] = [];
    const seen = new Set<string>();
    const pushTerm = (value: string | undefined): void => {
      if (!value) return;
      const key = normalizeSymptomKey(value);
      if (!key || seen.has(key)) return;
      seen.add(key);
      terms.push(value);
    };

    for (const name of symptom.names) pushTerm(name);
    for (const alias of symptom.definition.aliases ?? []) pushTerm(alias);
    for (const locale in symptom.definition.i18n ?? {}) {
      if (Object.prototype.hasOwnProperty.call(symptom.definition.i18n, locale)) {
        pushTerm(symptom.definition.i18n?.[locale]);
      }
    }
    const propositions = conditionOnlySymptomKeys(symptom.definition, symptom.conditionAliases);
    propositions.delete(normalizeSymptomKey(canonicalTerm ?? ""));
    for (const key of seen) if (!propositions.has(key))
      DEFAULT_NOMINAL_SYMPTOMS[key] = symptom.definition;
    for (const locale in symptom.definition.conditionI18n ?? {}) {
      if (Object.prototype.hasOwnProperty.call(symptom.definition.conditionI18n, locale)) {
        pushTerm(symptom.definition.conditionI18n?.[locale]);
      }
    }

    for (const alias of symptom.conditionAliases ?? []) pushTerm(alias);

    return {
      canonical: normalizeSymptomKey(canonicalTerm ?? ""),
      definition: symptom.definition,
      terms
    };
  });

export const DEFAULT_SYMPTOM_DEFINITIONS: Record<string, SymptomDefinition> = (() => {
  const definitions: Record<string, SymptomDefinition> = {};
  for (const entry of DEFAULT_SYMPTOM_ENTRIES) {
    for (const term of entry.terms) {
      const key = normalizeSymptomKey(term);
      if (key) definitions[key] = entry.definition;
    }
  }
  // A general complaint ("มีอาการ") is readable but names no codable finding.
  for (const symptom of source.uncodedSymptoms)
    for (const name of symptom.names) definitions[normalizeSymptomKey(name)] ??= symptom.definition;
  return definitions;
})();

function resolveSymptomDefinitionFromMap(
  surface: string,
  map: Record<string, SymptomDefinition> | undefined
): SymptomDefinition | undefined {
  if (!map) return undefined;
  const target = normalizeSymptomKey(surface);
  for (const configuredSurface in map) {
    if (!Object.prototype.hasOwnProperty.call(map, configuredSurface)) continue;
    const definition = map[configuredSurface];
    const surfaces = [
      configuredSurface,
      definition.text,
      ...(definition.aliases ?? []),
      ...Object.keys(definition.i18n ?? {}).map((locale) => definition.i18n?.[locale]),
      ...Object.keys(definition.conditionI18n ?? {}).map((locale) => definition.conditionI18n?.[locale])
    ];
    if (surfaces.some((candidate) => candidate && normalizeSymptomKey(candidate) === target)) {
      return cloneDefinition(definition);
    }
  }
  return undefined;
}

/** Internal stock read view; callers inspect immutable terminology and do not own it. */
export function readDefaultSymptomDefinition(surface: string): Readonly<SymptomDefinition> | undefined {
  return DEFAULT_SYMPTOM_DEFINITIONS[normalizeSymptomKey(surface)];
}

const UNCODED_SYMPTOM_KEYS = new Set<string>();
for (const symptom of source.uncodedSymptoms)
  for (const name of symptom.names) UNCODED_SYMPTOM_KEYS.add(normalizeSymptomKey(name));

/** A general complaint without its own finding. */
export function isUncodedSymptom(surface: string): boolean {
  return UNCODED_SYMPTOM_KEYS.has(normalizeSymptomKey(surface));
}

const STATE_PHRASES: ReadonlySet<string> = new Set(source.conditionQualifiers.states.reduce<string[]>((names, state) =>
  names.concat(state.names.map(normalizeSymptomKey).filter(name => /\s|^ยังไม่/u.test(name) && !/instructed|directed|told/u.test(name))),
  source.conditionQualifiers.statePhrases));

/** "not eating", "able to swallow": several words that state one condition of the patient. */
export function isPatientStatePhrase(surface: string): boolean {
  return STATE_PHRASES.has(normalizeSymptomKey(surface));
}

type Wording = { en: string[]; th: string[] };
const wordingMatching = (entries: readonly Wording[], text: string): Wording | undefined =>
  entries.find(entry => [...entry.en, ...entry.th].some(name => normalizeSymptomKey(name) === text));
const ELAPSED = new RegExp("^(.*?)\\s*(" + source.elapsedTimes.leads.map(lead => [...lead.en.map(word => "\\b" + word), ...lead.th].filter(Boolean).join("|"))
  .join("|") + ")?\\s*(\\d+(?:\\.\\d+)?(?:\\s*-\\s*\\d+(?:\\.\\d+)?)?)\\s*([^\\d\\s]+)$", "iu");

/** What has not happened ("no relief", "ไม่ถ่ายอุจจาระ"), with the time it was
 * awaited. That time belongs to the finding, never to the medicine's schedule. */
export function absentFindingDefinition(surface: string): SymptomDefinition | undefined {
  const text = surface.trim(), whole = wordingMatching(source.absentFindings, normalizeSymptomKey(text));
  if (whole) return { text: whole.en[0], i18n: { th: whole.th[0] } };
  const elapsed = ELAPSED.exec(text), finding = elapsed && wordingMatching(source.absentFindings, normalizeSymptomKey(elapsed[1]));
  if (!finding) return undefined;
  const unit = wordingMatching(source.elapsedTimes.units, elapsed![4].toLowerCase());
  const lead = wordingMatching(source.elapsedTimes.leads, (elapsed![2] ?? "").toLowerCase());
  if (!unit || !lead) return undefined;
  const count = elapsed![3];
  return { text: `${finding.en[0]} ${lead.en[0]} ${count} ${unit.en[count === "1" ? 0 : 1]}`,
    i18n: { th: `${finding.th[0]}${lead.th[0]} ${count} ${unit.th[0]}` } };
}

export function resolveSymptomDefinition(
  surface: string,
  ...customMaps: Array<Record<string, SymptomDefinition> | undefined>
): SymptomDefinition | undefined {
  for (const map of customMaps) {
    const custom = resolveSymptomDefinitionFromMap(surface, map);
    if (custom) return custom;
  }
  const definition = readDefaultSymptomDefinition(surface);
  return definition ? cloneDefinition(definition) : absentFindingDefinition(surface);
}

/** Internal immutable stock read view; public lookup APIs still return their copies. */
export function defaultSymptomDefinitionByCoding(system: string, code: string, display?: string): Readonly<SymptomDefinition> | undefined {
  for (const symptom of DEFAULT_SYMPTOM_SOURCE) {
    const coding = symptom.definition.coding;
    if (coding?.system === system && coding.code === code &&
        (display === undefined || coding.display === display || coding.display !== undefined &&
          normalizeSymptomKey(coding.display) === normalizeSymptomKey(display))) return symptom.definition;
  }
  return undefined;
}

export function findSymptomDefinitionByCoding(
  system: string,
  code: string
): SymptomDefinition | undefined {
  const definition = defaultSymptomDefinitionByCoding(system, code);
  return definition ? cloneDefinition(definition) : undefined;
}

/** Internal exact stock text check; no display or alias fallback. */
export function matchesDefaultSymptomText(
  system: string, code: string, text: string | undefined
): boolean {
  // A broad coding can identify multiple distinct registered symptom texts.
  for (const { definition } of DEFAULT_SYMPTOM_SOURCE) {
    if (definition.coding?.system === system && definition.coding.code === code && definition.text === text)
      return true;
  }
  return false;
}

/** Internal normalized stock wording check; retain the existing display fallback. */
export function matchesDefaultSymptomWording(
  system: string, code: string, wording: string
): boolean {
  const definition = defaultSymptomDefinitionByCoding(system, code);
  return definition !== undefined && normalizeSymptomKey(wording) ===
    normalizeSymptomKey(definition.text ?? definition.coding?.display ?? "");
}

/** Internal translation view; the importer creates its own output map.
 * A supplied complete label must name the same finding before stock fallback. */
export function defaultSymptomTextTranslations(
  system: string | undefined, code: string | undefined, wording: string | undefined
): Readonly<Record<string, string>> | undefined {
  if (system === undefined || !code) return undefined;
  const definition = wording ? DEFAULT_SYMPTOM_DEFINITIONS[normalizeSymptomKey(wording)] ??
      defaultSymptomDefinitionByCoding(system, code, wording)
    : defaultSymptomDefinitionByCoding(system, code);
  return definition?.coding?.system === system && definition.coding.code === code
    ? definition.i18n : undefined;
}

export function listSymptomDefinitions(): SymptomDefinition[] {
  const definitions: SymptomDefinition[] = [];
  for (const symptom of DEFAULT_SYMPTOM_SOURCE) {
    definitions.push(cloneDefinition(symptom.definition));
  }
  return definitions;
}

/** Shared exact selection keys for grammar ownership and later coding. */
export function buildCombinedPrnReasonCanonical(
  request: PrnReasonLookupRequest
): string | undefined {
  if (!request.locativeSiteCanonical || !request.headCanonical) {
    return undefined;
  }
  return normalizeSymptomKey(`${request.locativeSiteCanonical} ${request.headCanonical}`);
}

export function collectPrnReasonLookupCanonicals(request: PrnReasonLookupRequest): string[] {
  const canonicals: string[] = [];
  const seen = new Set<string>();
  const pushCanonical = (value: string | undefined) => {
    const normalized = normalizeSymptomKey(value ?? "");
    if (!normalized || seen.has(normalized)) {
      return;
    }
    seen.add(normalized);
    canonicals.push(normalized);
  };

  pushCanonical(request.canonical);
  pushCanonical(buildCombinedPrnReasonCanonical(request));
  pushCanonical(request.headCanonical);

  return canonicals;
}

export function matchPrnReasonSelection(
  selections: PrnReasonSelection | PrnReasonSelection[] | undefined,
  request: PrnReasonLookupRequest
): PrnReasonSelection | undefined {
  if (!selections) {
    return undefined;
  }
  const canonicals = collectPrnReasonLookupCanonicals(request);
  const normalizedText = normalizeSymptomKey(request.text);
  const requestRange = request.range;
  for (const selection of Array.isArray(selections) ? selections : [selections]) {
    if (!selection) {
      continue;
    }
    let matched = false;
    if (selection.range) {
      if (!requestRange) {
        continue;
      }
      if (
        selection.range.start !== requestRange.start ||
        selection.range.end !== requestRange.end
      ) {
        continue;
      }
      matched = true;
    }
    if (selection.canonical) {
      if (!arrayIncludes(canonicals, normalizeSymptomKey(selection.canonical))) {
        continue;
      }
      matched = true;
    } else if (selection.text) {
      const normalizedSelection = normalizeSymptomKey(selection.text);
      if (!arrayIncludes(canonicals, normalizedSelection) && normalizedSelection !== normalizedText) {
        continue;
      }
      matched = true;
    }
    if (!selection.range && !selection.canonical && !selection.text) {
      continue;
    }
    if (matched) {
      return selection;
    }
  }
  return undefined;
}
