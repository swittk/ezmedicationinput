import { stockSymptoms } from "#stock/symptoms";
export type { SymptomDictionaryEntry } from "./stock-symptom-data";
import { FhirCoding, SymptomDefinition, PrnReasonLookupRequest, PrnReasonSelection } from "./types";
import { normalizeLoosePhraseKey } from "./utils/text";
import { arrayIncludes } from "./utils/array";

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
  let clauses:Record<string,readonly string[]>|undefined;
  if(definition.finiteClauses){clauses={};for(const locale of Object.keys(definition.finiteClauses))clauses[locale]=[...definition.finiteClauses[locale]];}
  return {
    coding: cloneCoding(definition.coding),
    text: definition.text,
    aliases: definition.aliases ? [...definition.aliases] : undefined,
    i18n: definition.i18n ? { ...definition.i18n } : undefined,
    ...(clauses?{finiteClauses:clauses}:{}),
    conditionI18n: definition.conditionI18n ? { ...definition.conditionI18n } : undefined
  };
}

export const DEFAULT_SYMPTOM_ENTRIES = stockSymptoms.entries;

export const DEFAULT_SYMPTOM_DEFINITIONS: Record<string, SymptomDefinition> = (() => {
  const definitions: Record<string, SymptomDefinition> = {};
  const fixes = stockSymptoms.replacements;
  let ordinal = 0, correction = 0;
  for (const entry of DEFAULT_SYMPTOM_ENTRIES) {
    for (const term of entry.terms) {
      const next = fixes[correction];
      if (next && next[0] === ordinal) {
        definitions[next[1]] = entry.definition;
        correction++;
      } else definitions[term] = entry.definition;
      ordinal++;
    }
  }
  return definitions;
})();

function symptomSurfaces(configuredSurface: string, definition: SymptomDefinition) {
  return [
    configuredSurface,
    definition.text,
    ...(definition.aliases ?? []),
    ...Object.keys(definition.i18n ?? {}).map((locale) => definition.i18n?.[locale]),
    ...Object.keys(definition.conditionI18n ?? {}).map((locale) => definition.conditionI18n?.[locale])
  ];
}

type SymptomCatalog = Record<string, SymptomDefinition>;
interface FindingEntry {readonly source:string;readonly definition:SymptomDefinition}
interface SymptomPostings {
  exact: Map<string, FindingEntry>;
  ordered?: string[];
}

const symptomPostings = new WeakMap<SymptomCatalog, SymptomPostings>();

/** Exact and prefix lookups share one vocabulary per configured catalog. */
function findingPostings(catalog: SymptomCatalog): SymptomPostings {
  const known = symptomPostings.get(catalog);
  if (known) return known;
  const exact = new Map<string, FindingEntry>();
  for (const key of Object.keys(catalog)) {
    const definition = catalog[key],entry={definition,source:normalizeSymptomKey(key)};
    for (const surface of symptomSurfaces(key, definition)) {
      if (!surface) continue;
      const normalized = normalizeLoosePhraseKey(surface, false);
      // Match the original first-definition priority, including aliases.
      if (!exact.has(normalized)) exact.set(normalized, entry);
    }
  }
  const postings = { exact };
  symptomPostings.set(catalog, postings);
  return postings;
}

/** Read a configured indication with the original catalog's registered
 * spellings and precedence. Prefer explicit canonical keys, then the
 * first selected alias (including localized nominal or finite wording).
 * No stock fallback here: an independent caller selection or resolver
 * keeps its own priority in the outer terminology pipeline. */
export function readConfiguredFinding(catalog:SymptomCatalog|undefined,canonical:string|string[]):Readonly<SymptomDefinition>|undefined {
 if(!catalog)return;
 const keys=Array.isArray(canonical)?canonical.map(normalizeSymptomKey):[normalizeSymptomKey(canonical)];
 for(const key of keys)if(key&&catalog[key])return catalog[key];
 const exact=findingPostings(catalog).exact;
 for(const key of keys){const value=key&&exact.get(key);if(value)return value.definition;}
}

/** Registration consumes exactly the terminology provider's real configured
 * keys (including localized aliases), not an independently maintained list. */
export function symptomVocabularySurfaces(map?: SymptomCatalog): readonly string[] {
  return map ? Array.from(findingPostings(map).exact.keys()) : Object.keys(DEFAULT_SYMPTOM_DEFINITIONS);
}

/** Finite propositions and bare nominal aliases use the same original
 * terminology precedence, but only the former are full clauses. */
export function* symptomClauseSurfaces(...maps:Array<SymptomCatalog|undefined>){
 const seen=new Set<string>();
 function* clauses(base:string,original:SymptomDefinition,stock:boolean){
  if(!original.finiteClauses)return;
  for(const locale of Object.keys(original.finiteClauses))for(const surface of original.finiteClauses[locale]){
   const key=normalizeSymptomKey(surface);
   if(!key||seen.has(key))continue;
   // An exact caller term or override of the original nominal is
   // authoritative; it cannot silently inherit another finding's verb.
   const prior=maps.find(m=>!!m&&findingPostings(m).exact.has(key));
   if(prior&&findingPostings(prior).exact.get(key)?.definition!==original)continue;
   const owner=maps.find(m=>!!m&&findingPostings(m).exact.has(normalizeSymptomKey(base)));
   if(owner&&findingPostings(owner).exact.get(normalizeSymptomKey(base))?.definition!==original)continue;
   seen.add(key);yield {surface,locale,definition:original,base,stock};
  }
 }
 for(const m of maps)if(m)for(const key of Object.keys(m))yield* clauses(key,m[key],false);
 for(const entry of DEFAULT_SYMPTOM_ENTRIES)yield* clauses(entry.canonical,entry.definition,true);
}

/** The same aliases that can own an exact finding can extend through
 * a proposed predicate boundary. */
export function hasSymptomPrefix(prefix: string, map: SymptomCatalog | undefined): boolean {
  if (!map) return false;
  const key = normalizeSymptomKey(prefix).toUpperCase();
  const index = findingPostings(map);
  let terms = index.ordered;
  if (!terms) {
    terms = [];
    for (const term of index.exact.keys()) terms.push(term.toUpperCase());
    terms.sort(); index.ordered = terms;
  }
  let low = 0, high = terms.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (terms[mid] < key) low = mid + 1;
    else high = mid;
  }
  return terms[low]?.startsWith(key) ?? false;
}

let stockSymptomSurfaces: string[] | undefined;

/** Exact and continuing surfaces of the same selected finding catalogs. */
export function symptomSurfaceState(surface: string, map?: SymptomCatalog): 0 | 1 | 2 {
  const key = normalizeSymptomKey(surface);
  if (!key) return 1;
  if (DEFAULT_SYMPTOM_DEFINITIONS[key] || map && findingPostings(map).exact.has(key)) return 2;
  if (hasSymptomPrefix(surface, map)) return 1;
  let ordered = stockSymptomSurfaces;
  if (!ordered) {
    ordered = [];
    for (const term of Object.keys(DEFAULT_SYMPTOM_DEFINITIONS)) ordered.push(term.toUpperCase());
    ordered.sort(); stockSymptomSurfaces = ordered;
  }
  const prefix = key.toUpperCase();
  let low = 0, high = ordered.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (ordered[mid] < prefix) low = mid + 1;
    else high = mid;
  }
  return ordered[low]?.startsWith(prefix) ? 1 : 0;
}

/** Internal stock read view; callers inspect immutable terminology and do not own it. */
export function readDefaultSymptomDefinition(surface: string): Readonly<SymptomDefinition> | undefined {
  return DEFAULT_SYMPTOM_DEFINITIONS[normalizeSymptomKey(surface)];
}

/** The stock dictionary declares its canonical English names. A caller's
 * surface or Coding.display has no implicit language or translation. */
export function selectedSymptomDefinition(surface:string,...customMaps:Array<Record<string,SymptomDefinition>|undefined>):
 {definition:SymptomDefinition;stock:boolean;source?:string}|undefined {
  for(const map of customMaps){const entry=map&&findingPostings(map).exact.get(normalizeSymptomKey(surface));if(entry)return {definition:cloneDefinition(entry.definition),stock:false,source:entry.source};}
  const stock=readDefaultSymptomDefinition(surface);return stock?{definition:cloneDefinition(stock),stock:true}:undefined;
}
export function resolveSymptomDefinition(surface:string,...customMaps:Array<Record<string,SymptomDefinition>|undefined>):SymptomDefinition|undefined {
  return selectedSymptomDefinition(surface,...customMaps)?.definition;
}

/** Internal immutable stock read view; public lookup APIs still return their copies. */
export function defaultSymptomDefinitionByCoding(system: string, code: string, display?: string): Readonly<SymptomDefinition> | undefined {
  for (const symptom of DEFAULT_SYMPTOM_ENTRIES) {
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

/** Internal normalized stock wording check; retain the existing display fallback. */
export function matchesDefaultSymptomWording(
  system: string, code: string, wording: string
): boolean {
  const definition = defaultSymptomDefinitionByCoding(system, code);
  return definition !== undefined && normalizeSymptomKey(wording) ===
    normalizeSymptomKey(definition.text ?? definition.coding?.display ?? "");
}

/** A complete name selects the particular finding, even when a broader
 * stock entry shares its code. Require agreement with the supplied coding. */
export function defaultSymptomForWording(
  system: string | undefined, code: string | undefined, wording: string | undefined
): Readonly<SymptomDefinition> | undefined {
  if (system === undefined || !code) return undefined;
  const definition = wording ? DEFAULT_SYMPTOM_DEFINITIONS[normalizeSymptomKey(wording)] ??
      defaultSymptomDefinitionByCoding(system, code, wording)
    : defaultSymptomDefinitionByCoding(system, code);
  return definition?.coding?.system === system && definition.coding.code === code
    ? definition : undefined;
}

/** Internal translation view; the importer creates its own output map. */
export function defaultSymptomTextTranslations(
  system: string | undefined, code: string | undefined, wording: string | undefined
): Readonly<Record<string, string>> | undefined {
  return defaultSymptomForWording(system, code, wording)?.i18n;
}

export function listSymptomDefinitions(): SymptomDefinition[] {
  const definitions: SymptomDefinition[] = [];
  for (const symptom of DEFAULT_SYMPTOM_ENTRIES) {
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

export function wholePrnReasonLookupCanonicals(request: PrnReasonLookupRequest): string[] {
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

  // A located phrase retains its authored governor. A localized normalization
  // of that governor is another whole spelling, not the sole lookup key.
  if (request.locativeSiteCanonical || request.locativeSiteCoding?.code) pushCanonical(request.text);
  pushCanonical(request.canonical);
  pushCanonical(buildCombinedPrnReasonCanonical(request));

  return canonicals;
}

export function collectPrnReasonLookupCanonicals(request: PrnReasonLookupRequest): string[] {
  const keys=wholePrnReasonLookupCanonicals(request),focus=normalizeSymptomKey(request.headCanonical??"");
  if(focus && !arrayIncludes(keys,focus)) keys.push(focus);
  return keys;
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
