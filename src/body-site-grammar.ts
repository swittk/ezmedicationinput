import { selectedSpatialRelation, spatialTargetPresentation, type NativeSpatialRelation } from "./body-site-spatial-wording";
import { inferMedicationLocale } from "./locale-detection";
import { selectedNominalSiteLabels, type AttributiveSiteHead, type NominalSiteWording } from "./body-site-nominal-wording";
import { getInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { localizedValue } from "./localization";
import type { Token } from "./parser-state";
import { BODY_SITE_LATERALITIES, DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey, splitBodySiteLaterality } from "./maps";
import { matchAdviceSiteCoordination } from "./advice-locale-adapter";
import { registeredBilateralBodySiteDefinition } from "./body-site-target";
import { SNOMED_CT_BILATERAL_QUALIFIER_CODE } from "./snomed";
import { mergeI18nRecords } from "./fhir-translations";
import { DEFAULT_SYMPTOM_DEFINITIONS, resolveSymptomDefinition } from "./symptom-terminology";
import { objectEntries } from "./utils/object";
import { isLoosePhraseSeparatorChar } from "./utils/text";
import { AMBIGUOUS_DIGIT_SITE_KEYS, HAND_CONTEXT_KEYS, FOOT_CONTEXT_KEYS } from "./body-site-context-terminology";
import { BodySiteCode, BodySiteDefinition, BodySiteSpatialRelation, FhirCoding, RouteCode,
  type BodySiteRestriction, type BodySiteRestrictionPredicate, type TextRange } from "./types";
import {
  LOCATIVE_PHRASES_BY_FIRST, joinedBodySiteLocatives,
  BODY_SITE_LOCATIVE_RELATIONS,
  BODY_SITE_SPATIAL_RELATION_CODINGS,
  getBodySiteRelationRealization,
  listBodySiteRelationDefinitions,
  normalizeBodySiteRelation, resolveActionRelationSurface, relationHasSemanticClass
} from "./relation-terminology";
import type { BodySiteLocativeRelation } from "./relation-terminology";
import {
  BODY_SITE_ADJECTIVE_SUFFIXES,
  EVENT_ARTICLE_TOKENS, SITE_FILLERS,
  BODY_SITE_SPATIAL_HEADS, BODY_SITE_PARTITIVE_HEAD_LEMMAS, BODY_SITE_ATTRIBUTIVE_LATERALITY,
  BODY_SITE_ATTRIBUTIVE_MODIFIERS,
  BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N,
  BODY_SITE_POSTPOSITIVE_MODIFIERS,
  BODY_SITE_BARE_NOMINAL_PREFIXES,
  BODY_SITE_DISPLAY_PENALTY_WORDS,
  BODY_SITE_PARTITIVE_CONNECTORS,
  BODY_SITE_PARTITIVE_HEADS,
  BODY_SITE_PARTITIVE_MODIFIERS,
  NASAL_SITE_WORDS,
  OPHTHALMIC_SITE_WORDS,
  OTIC_SITE_WORDS,
  SITE_RESTRICTION_PREDICATES,
  SITE_RESTRICTION_PREDICATES_BY_LEMMA,
  SITE_RESTRICTION_PREDICATE_INTRODUCERS,
  coordinationConnectorKind,
  normalizeTokenLower
} from "./hpsg/lexical-classes";

const SNOMED_SYSTEM = "http://snomed.info/sct";

const DEFAULT_SITE_SYNONYM_KEYS = (() => {
  const map = new Map<BodySiteDefinition, string[]>();
  for (const [key, definition] of objectEntries(DEFAULT_BODY_SITE_SNOMED)) {
    if (!definition) {
      continue;
    }
    const normalized = key.trim();
    if (!normalized) {
      continue;
    }
    const existing = map.get(definition);
    if (existing) {
      if (existing.indexOf(normalized) === -1) {
        existing.push(normalized);
      }
    } else {
      map.set(definition, [normalized]);
    }
  }
  return map;
})();

export type BodySiteGrammarKind = "nominal" | "partitive" | "locative";
export type { BodySiteLocativeRelation };

export type BodySiteQualifierFeatures =
  | { kind: "symptom"; relation: string; text: string; canonical: string; coding?: FhirCoding; i18n?: Record<string, string> }
  | { kind: "site"; relation: string; text: string; targetText: string; targetCoding?: FhirCoding };

export interface BodySiteNominalFeatures {
  kind: "nominal";
  text: string;
  canonical: string;
  coding?: FhirCoding;
  article: "definite" | "bare";
  qualifier?: BodySiteQualifierFeatures;
}

export interface BodySitePartitiveFeatures {
  kind: "partitive";
  canonical: string;
  part: string;
  relationKey?: string;
  whole: BodySiteNominalFeatures;
  attributive?: boolean;
  qualifier?: BodySiteQualifierFeatures;
}

export interface BodySiteLocativeFeatures {
  kind: "locative";
  relation: BodySiteLocativeRelation;
  target: BodySiteNominalFeatures | BodySitePartitiveFeatures;
  qualifier?: BodySiteQualifierFeatures;
}

export type BodySiteFeatureStructure =
  | BodySiteNominalFeatures
  | BodySitePartitiveFeatures
  | BodySiteLocativeFeatures;

export type BodySiteObjectWording = readonly (string | BodySiteRestriction | { kind: "site-object"; features: BodySiteFeatureStructure })[];

export interface ResolvedBodySitePhrase {
  lookupCanonical: string;
  resolutionCanonical: string;
  canonical: string;
  displayText: string;
  coding?: FhirCoding;
  spatialRelation?: BodySiteSpatialRelation;
  definition?: BodySiteDefinition;
  features: BodySiteFeatureStructure;
  englishObjectText: string;
  englishObjectWording?: BodySiteObjectWording;
  /** Composed localization of clinical qualifier + known nominal head.
   * It deliberately grants no code to a qualified site merely because its
   * unqualified anatomy is coded. */
  siteI18n?: Record<string, string>;
  nominalWording?: NominalSiteWording;
  /** Registered modifiers retained outside the selected anatomical head. */
  nominalModifiers?: readonly string[];
  restrictions?: BodySiteRestriction[];
  preferredPreposition?: "to" | "at" | "in" | "into";
}

export interface BodySitePhraseContext {
  bodySiteContext?: string;
  allowTerminalModifierInheritance?: boolean;
  /** A selected anatomical destination or coded label can carry a determiner. */
  allowSiteDeterminer?: boolean;
  /** Actual bounded nominal tokens; lexical focus meaning does not replace authored anatomy. */
  nominalTokens?: readonly Token[];
}

/** The existing relation and clinical lexicons own qualified modifiers. They
 * prove a complete nominal without making it an alias for the bare anatomy. */
const BODY_SITE_ATTRIBUTIVE_RELATIONS: ReadonlySet<string> = (() => {
  const modifiers = new Set<string>();
  for (const definition of listBodySiteRelationDefinitions()) {
    if (!definition.coding || definition.locative || definition.grammar.qualifierTarget) continue;
    for (const alias of definition.aliases) modifiers.add(alias);
  }
  return modifiers;
})();

export function isBodySiteNominalModifier(word: string): boolean {
  return BODY_SITE_ATTRIBUTIVE_MODIFIERS.has(word) ||
    SITE_RESTRICTION_PREDICATES.has(word) || Boolean(DEFAULT_SYMPTOM_DEFINITIONS[word]) ||
    BODY_SITE_ATTRIBUTIVE_RELATIONS.has(word);
}

/** A locative governor with only determiner/modifier daughters still awaits
 * its anatomical head. An ambiguous route word cannot close that nominal. */
export function bodySiteModifierHasLocativeGovernor(parts: readonly Token[], index: number): boolean {
  let before = index - 1, modifier = false;
  while (before >= 0) {
    const word = normalizeTokenLower(parts[before]);
    if (isBodySiteNominalModifier(word)) modifier = true;
    else if (!EVENT_ARTICLE_TOKENS.has(word)) break;
    before--;
  }
  return modifier && before >= 0 &&
    relationHasSemanticClass(resolveActionRelationSurface(normalizeTokenLower(parts[before])), "locative");
}

function bodySiteModifierMember(word: string, before?: string, after?: string): boolean {
  return isBodySiteNominalModifier(word) || BODY_SITE_BARE_NOMINAL_PREFIXES.has(word) ||
    coordinationConnectorKind(word) === "conjunction" && before !== undefined &&
    isBodySiteNominalModifier(before) && isBodySiteNominalModifier(after ?? "");
}

function bodySiteModifierPrefix(words: readonly string[], following?: string): string[] | undefined {
  if (!words.every((word, index) => bodySiteModifierMember(word, words[index - 1], words[index + 1] ?? following)))
    return undefined;
  return words.filter(word => coordinationConnectorKind(word) !== "conjunction");
}

/** Complete registered nominal evidence only. A caller must still license its
 * grammatical role; this lookup does not attach a site or suppress an action. */
export function bodySiteModifierNominalAt(
  parts: readonly Token[], index: number, customSiteMap?: Record<string, BodySiteDefinition>,
  context?: BodySitePhraseContext, limit = parts.length
): { start: number; end: number; site: ResolvedBodySitePhrase } | undefined {
  if (!parts[index] || !isBodySiteNominalModifier(normalizeTokenLower(parts[index]))) return undefined;
  let start = index;
  while (start > 0) {
    let previous = start - 1;
    if (coordinationConnectorKind(normalizeTokenLower(parts[previous])) === "conjunction") previous--;
    if (previous >= 0 && parts[previous].original === ",") previous--;
    if (previous >= 0 && isBodySiteNominalModifier(normalizeTokenLower(parts[previous]))) start = previous;
    else break;
  }
  let nominalEnd: number | undefined, site: ResolvedBodySitePhrase | undefined, remainingWords = 5;
  for (let end = index + 1; end <= limit && remainingWords > 0; end++) {
    const part = parts[end - 1];
    const conjunction = coordinationConnectorKind(normalizeTokenLower(part)) === "conjunction";
    if (part.original === "," || conjunction) {
      const before = conjunction && parts[end - 2]?.original === "," ? end - 3 : end - 2;
      const after = part.original === "," && parts[end] &&
        coordinationConnectorKind(normalizeTokenLower(parts[end])) === "conjunction" ? end + 1 : end;
      if (!parts[before] || !parts[after] ||
          !isBodySiteNominalModifier(normalizeTokenLower(parts[before])) ||
          !isBodySiteNominalModifier(normalizeTokenLower(parts[after]))) break;
    } else {
      if (/^[;.!?:]$/u.test(part.original)) break;
      remainingWords--;
    }
    if (end <= index + 1) continue;
    const daughter = parts.slice(start, end);
    const authored = daughter.map(part => part.original).join(" ");
    let resolved = resolveBodySiteLexemeMeaning(authored, customSiteMap, context);
    if (!resolved?.coding && !resolved?.definition) {
      // The lexer already selected the modifier's meaning. Keep the anatomical
      // head's exact authored/provider identity while composing that modifier.
      const selected = daughter.map(part => isBodySiteNominalModifier(normalizeTokenLower(part))
        ? normalizeTokenLower(part) : part.original).join(" ");
      if (selected !== authored) resolved = resolveBodySiteLexemeMeaning(selected, customSiteMap, context);
    }
    if (resolved?.coding || resolved?.definition) {
      nominalEnd = end;
      site = resolved;
    }
  }
  return nominalEnd !== undefined && site ? { start, end: nominalEnd, site } : undefined;
}

interface BodySiteAliasIndex {
  normalized: Map<string, BodySiteDefinition>;
  firstConflict?: Map<string, BodySiteDefinition>;
  suffixes?: BodySiteAliasNode;
  prefixes?: BodySiteAliasNode;
}
interface BodySiteAliasNode {
  terminal?: true;
  next?: Map<string, BodySiteAliasNode>;
}

const BODY_SITE_ALIAS_INDEXES = new WeakMap<Record<string, BodySiteDefinition>, BodySiteAliasIndex>();

function buildOrGetBodySiteAliasIndex(map: Record<string, BodySiteDefinition>): BodySiteAliasIndex {
  const cached = BODY_SITE_ALIAS_INDEXES.get(map);
  if (cached) return cached;
  const index: BodySiteAliasIndex = { normalized: new Map() };
  function add(name: string, definition: BodySiteDefinition) {
    const key = normalizeBodySiteKey(name);
    const previous = index.normalized.get(key);
    if (previous && previous !== definition) {
      // The clinical grammar uses the latest normalized alias. Final site
      // resolution uses the earliest declared one. Exact keys precede both.
      if (!key) return;
      if (!index.firstConflict?.has(key)) (index.firstConflict ??= new Map()).set(key, previous);
    }
    index.normalized.set(key, definition);
  }
  // Whole registered localized names are lexical aliases too. Explicit
  // keys/aliases keep their original priority when a translation is shared.
  for (const [, definition] of objectEntries(map))
    if (definition.i18n) for (const locale of Object.keys(definition.i18n)) {
      const text=definition.i18n[locale]; if(text&&!index.normalized.has(normalizeBodySiteKey(text)))add(text,definition);
    }
  const labels = map === DEFAULT_BODY_SITE_SNOMED ? undefined : new Map<string, BodySiteDefinition | null>();
  for (const [key, definition] of objectEntries(map)) {
    add(key, definition);
    for (const alias of definition.aliases ?? []) add(alias, definition);
    if (labels && definition.text) {
      const name = normalizeBodySiteKey(definition.text), previous = labels.get(name);
      labels.set(name, previous === undefined || previous === definition ? definition : null);
    }
  }
  // The chosen wording is a valid readback alias only when it identifies
  // one original declaration and does not shadow an already registered name.
  if (labels) for (const [name, definition] of labels)
    if (name && definition && !index.normalized.has(name) && !lookupBodySiteDefinition(DEFAULT_BODY_SITE_SNOMED, name))
      index.normalized.set(name, definition);
  BODY_SITE_ALIAS_INDEXES.set(map, index);
  return index;
}

/** Original finite names, including the declared normalized aliases actually
 * participating in the anatomy postings. No nearby head selects these. */
export function registeredBodySiteSurfaces(map:Record<string,BodySiteDefinition>){
  return buildOrGetBodySiteAliasIndex(map).normalized.keys();
}

function aliasTrie(index: BodySiteAliasIndex, backwards: boolean): BodySiteAliasNode {
  const prior = backwards ? index.suffixes : index.prefixes;
  if (prior) return prior;
  const root: BodySiteAliasNode = {};
  for (const alias of index.normalized.keys()) {
    if (!alias) continue;
    let edge = root;
    for (let i = 0; i < alias.length; i++) {
      const unit = alias[backwards ? alias.length - i - 1 : i];
      const next = edge.next ??= new Map<string, BodySiteAliasNode>();
      let part = next.get(unit);
      if (!part) next.set(unit, part = {});
      edge = part;
    }
    edge.terminal = true;
  }
  if (backwards) index.suffixes = root;
  else index.prefixes = root;
  return root;
}

/** Only complete registered source nominals are proposed. Other grammar
 * roles remain available at their original token boundaries. */
export function registeredBodySitePrefixes(
  parts: readonly Token[], start: number, end: number, input: string,
  map: Record<string, BodySiteDefinition>, admits: (token: Token) => boolean,
  visit: (end: number) => void
): void {
  if (start >= end) return;
  let node = aliasTrie(buildOrGetBodySiteAliasIndex(map), false);
  let cursor = parts[start].sourceStart, seen = false, separator = false;
  for (let i = start; i < end; i++) {
    const token = parts[i];
    if (!admits(token)) return;
    while (cursor < token.sourceEnd) {
      const unit = String.fromCodePoint(input.codePointAt(cursor)!);
      cursor += unit.length;
      if (isLoosePhraseSeparatorChar(unit)) { separator = seen; continue; }
      if (separator) {
        const next = node.next?.get(" ");
        if (!next) return;
        node = next;
        separator = false;
      }
      const lowered = unit.toLowerCase();
      for (let i = 0; i < lowered.length; i++) {
        const next = node.next?.get(lowered[i]);
        if (!next) return;
        node = next;
      }
      seen = true;
    }
    if (node.terminal && !separator) visit(i + 1);
  }
}

/** Visit exact registered nominal starts, nearest first, at an original
 * right boundary. An unrelated registration adds no traversal. The
 * caller still validates the normal typed nominal at every actual hit. */
export function registeredBodySiteSuffix(
  parts: readonly Token[], start: number, end: number, input: string,
  map: Record<string, BodySiteDefinition> | undefined, visit: (start: number) => boolean
): boolean {
  if (!map) return false;
  const index = buildOrGetBodySiteAliasIndex(map);
  let node: BodySiteAliasNode | undefined = aliasTrie(index, true);
  if (start >= end) return false;
  let cursor = parts[end - 1].sourceEnd;
  let seen = false, separator = false;
  for (let i = end - 1; i >= start; i--) {
    // Lexeme boundaries need not be spaces (for example, Thai). Read the
    // same original normalized source as the normal terminology lookup.
    const at = parts[i].sourceStart;
    while (cursor > at) {
      let begin = cursor - 1;
      const tail = input.charCodeAt(begin), head = input.charCodeAt(begin - 1);
      if (begin > at && tail >= 0xdc00 && tail <= 0xdfff && head >= 0xd800 && head <= 0xdbff)
        begin--;
      const unit = input.slice(begin, cursor);
      cursor = begin;
      if (isLoosePhraseSeparatorChar(unit)) { separator = seen; continue; }
      if (separator) {
        node = node.next?.get(" ");
        if (!node) return false;
        separator = false;
      }
      const lowered = unit.toLowerCase();
      for (let j = lowered.length - 1; j >= 0; j--) {
        node = node.next?.get(lowered[j]);
        if (!node) return false;
      }
      seen = true;
    }
    if (node.terminal && visit(i)) return true;
  }
  return false;
}

export function lookupBodySiteDefinition(
  map: Record<string, BodySiteDefinition> | undefined, canonical: string, firstMatch = false
): BodySiteDefinition | undefined {
  if (!map) return;
  const direct = map[canonical];
  if (direct) return direct;
  const index = buildOrGetBodySiteAliasIndex(map);
  return (firstMatch ? index.firstConflict?.get(canonical) : undefined) ?? index.normalized.get(canonical);
}

function contextContainsAny(context: string | undefined, keys: Set<string>): boolean {
  const normalized = normalizeBodySiteKey(context ?? "");
  if (!normalized) {
    return false;
  }
  for (const key of keys) {
    if (normalized === key || normalized.includes(key)) {
      return true;
    }
  }
  return false;
}

function resolveContextualBodySiteAlias(
  lookupCanonical: string,
  context?: BodySitePhraseContext
): string | undefined {
  if (!AMBIGUOUS_DIGIT_SITE_KEYS.has(lookupCanonical)) {
    return undefined;
  }
  if (contextContainsAny(context?.bodySiteContext, FOOT_CONTEXT_KEYS)) {
    return "between toes";
  }
  if (contextContainsAny(context?.bodySiteContext, HAND_CONTEXT_KEYS)) {
    return "between fingers";
  }
  return undefined;
}

export function buildBodySiteCoding(
  definition: BodySiteDefinition | undefined
): FhirCoding | undefined {
  const coding = definition?.coding;
  if (!coding?.code) {
    return undefined;
  }
  return {
    code: coding.code,
    display: coding.display,
    system: coding.system ?? SNOMED_SYSTEM,
    i18n: mergeI18nRecords(definition?.i18n, coding.i18n)
  };
}

function cloneBodySiteCode(
  coding: { code?: string; display?: string; system?: string; i18n?: Record<string, string> } | undefined
): BodySiteCode | undefined {
  if (!coding?.code) {
    return undefined;
  }
  return {
    code: coding.code,
    display: coding.display,
    system: coding.system ?? SNOMED_SYSTEM,
    i18n: mergeI18nRecords(coding.i18n)
  };
}

function lookupDefinitionForCanonical(
  canonical: string,
  customSiteMap?: Record<string, BodySiteDefinition>
): BodySiteDefinition | undefined {
  return (
    lookupBodySiteDefinition(customSiteMap, canonical) ??
    DEFAULT_BODY_SITE_SNOMED[canonical]
  );
}

/** Complementary declared sides can share one complete registered anatomical head. */
function coordinatedLateralityDefinition(
  canonical: string,
  customSiteMap?: Record<string, BodySiteDefinition>
): BodySiteDefinition | undefined {
  const firstEnd = canonical.indexOf(" ");
  if (firstEnd < 0) return undefined;
  const firstText = canonical.slice(0, firstEnd);
  const first = BODY_SITE_LATERALITIES.find(value =>
    value.textPrefix === firstText && value.code !== SNOMED_CT_BILATERAL_QUALIFIER_CODE);
  if (!first) return undefined;
  const coordination = matchAdviceSiteCoordination(canonical, "en");
  if (!coordination || coordination.left !== first.textPrefix ||
      coordinationConnectorKind(coordination.connector) !== "conjunction") return undefined;
  const right = splitBodySiteLaterality(normalizeBodySiteKey(coordination.right));
  if (!right || right.lateralityCode === first.code ||
      right.lateralityCode === SNOMED_CT_BILATERAL_QUALIFIER_CODE) return undefined;
  const bilateral = BODY_SITE_LATERALITIES.find(value =>
    value.code === SNOMED_CT_BILATERAL_QUALIFIER_CODE)!;
  const paired = lookupDefinitionForCanonical(bilateral.textPrefix + " " + right.baseText, customSiteMap);
  if (paired) return paired;
  const head = lookupDefinitionForCanonical(right.baseText, customSiteMap);
  if (!head) return undefined;
  return registeredBilateralBodySiteDefinition(head.coding);
}

function modifiedBodySiteDefinition(
  canonical: string,
  customSiteMap: Record<string, BodySiteDefinition> | undefined,
  allowAttributiveInheritance: boolean,
  nominalTokens?: readonly Token[]
): { canonical: string; definition: BodySiteDefinition; modifiers: string[] } | undefined {
  const terminalToken = nominalTokens && nominalTokens[nominalTokens.length - 1];
  const focus = terminalToken && normalizeTokenLower(terminalToken);
  const authoredFocus = terminalToken && normalizeBodySiteKey(terminalToken.original);
  // Only the actual terminal focus token supplies this lexical substitution.
  // Articles or anatomical aliases may change the preceding nominal independently.
  const modifierCanonical = focus && authoredFocus && focus !== authoredFocus &&
      BODY_SITE_POSTPOSITIVE_MODIFIERS.has(focus) && canonical.endsWith(authoredFocus)
    ? `${canonical.slice(0, -authoredFocus.length).trim()} ${focus}`.trim() : canonical;
  if (!allowAttributiveInheritance) {
    const firstSpace = modifierCanonical.indexOf(" ");
    if (firstSpace < 0 || !BODY_SITE_POSTPOSITIVE_MODIFIERS.has(modifierCanonical.slice(0, firstSpace)) &&
        !BODY_SITE_POSTPOSITIVE_MODIFIERS.has(modifierCanonical.slice(modifierCanonical.lastIndexOf(" ") + 1))) return undefined;
  }
  const words = modifierCanonical.split(/\s+/).filter(Boolean);
  let end = words.length;
  while (end > 1 && BODY_SITE_POSTPOSITIVE_MODIFIERS.has(words[end - 1])) end--;
  for (let start = 0; start < end; start++) {
    if (start === 0 && end === words.length) continue;
    const prefix = words.slice(0, start);
    const modifiers = bodySiteModifierPrefix(prefix, words[start]);
    if (!modifiers) break;
    // Focus restrictors preserve their selected anatomy in every lexical
    // entrypoint. Other inherited modifiers retain the caller's existing opt-in.
    if (!allowAttributiveInheritance && !prefix.every(word => BODY_SITE_POSTPOSITIVE_MODIFIERS.has(word))) continue;
    let head = words.slice(start, end).join(" ");
    let definition = lookupDefinitionForCanonical(head, customSiteMap) ??
      coordinatedLateralityDefinition(head, customSiteMap);
    if (!definition) {
      const nominal = withoutBodySiteNominalArticles(head);
      if (nominal !== head) {
        definition = lookupDefinitionForCanonical(nominal, customSiteMap) ??
          coordinatedLateralityDefinition(nominal, customSiteMap);
        if (definition) head = nominal;
      }
    }
    if (definition && modifiers.some(word =>
        !BODY_SITE_ATTRIBUTIVE_MODIFIERS.has(word) && !BODY_SITE_BARE_NOMINAL_PREFIXES.has(word))) {
      // A clinical or directional qualifier preserves the complete authored
      // site and the head's route/multiplicity, not the bare head's code.
      return { canonical, modifiers: [], definition: {
        text: canonical,
        internalRouteHint: definition.internalRouteHint ?? definition.routeHint,
        administrationTargetCount: definition.administrationTargetCount
      } };
    }
    if (!definition?.spatialRelation) {
      // Focus modifies the complete anatomical head, including a coded alias;
      // keep the head's relation and target independent of its displayed focus.
      // Decompose the shortened constituent without restoring a custom
      // display alias that may itself contain this same focus modifier.
      const headCoding = buildBodySiteCoding(definition);
      // A coded alias already owns nominal identity and cannot re-enter the
      // uncoded fallback; its registered display may expose a partitive head.
      const structuralHead = headCoding ? definition?.text ?? head : head;
      // Only a structural part can supply a relation here. Resolving an
      // unrelated bare head would reopen this same modifier succession.
      const features = bodySiteStructure(structuralHead, normalizeBodySiteKey(structuralHead), headCoding, customSiteMap);
      const spatial = features?.kind === "partitive"
        ? buildSpatialRelation(features, head, customSiteMap) : undefined;
      if (spatial) definition = {
        ...definition, spatialRelation: { ...spatial, sourceText: canonical }
      };
    }
    // A selected registered head may be deliberately uncoded and carry only
    // provider wording. Its identity still licenses the existing modifiers.
    if (definition) return {
      canonical: head, definition,
      modifiers: [...modifiers, ...words.slice(end)]
    };
  }
  return undefined;
}

/**
 * Interpret an open-class clinical modifier as an adjunct of a registered
 * nominal site, not as an alias for the bare anatomy's SNOMED code.
 * The symptom/predicate lexicons own the modifier meaning and locale; the
 * body-site lexicon owns the nominal head. Unknown modifiers stay source-only.
 */
function clinicalAttributiveSiteHeads(
  normalized: string,
  customSiteMap?: Record<string, BodySiteDefinition>
): NominalSiteWording["attributive"] {
  const words = normalized.split(/\s+/u).filter(Boolean);
  if (words.length < 2) return undefined;
  let heads: AttributiveSiteHead[] | undefined;
  const modifiers: NonNullable<BodySiteDefinition["i18n"]>[] = [];
  let clinical = false;
  for (let start = 1; start < words.length; start++) {
    const word = words[start - 1];
    // Adding later words cannot repair a rejected modifier prefix.
    // The exact Site suffix is useful only after the syntax is admitted.
    if (!bodySiteModifierMember(word, words[start - 2], words[start])) break;
    if (coordinationConnectorKind(word) !== "conjunction") {
      const symptom = DEFAULT_SYMPTOM_DEFINITIONS[word], restriction = SITE_RESTRICTION_PREDICATES.get(word);
      const localized = BODY_SITE_ATTRIBUTIVE_MODIFIER_I18N[word] ?? restriction?.i18n ??
        symptom?.conditionI18n ?? symptom?.i18n;
      if (!localized) break;
      modifiers.push(localized);
      if (!BODY_SITE_ATTRIBUTIVE_MODIFIERS.has(word) && (restriction || symptom)) clinical = true;
    }
    if (!clinical) continue;
    const definition = lookupDefinitionForCanonical(words.slice(start).join(" "), customSiteMap);
    if (!definition?.i18n) continue;
    (heads ??= []).push({ head: definition.i18n, modifierCount: modifiers.length });
  }
  return heads ? { heads, modifiers } : undefined;
}

function isAdjectivalSitePhrase(phrase: string): boolean {
  const normalized = phrase.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  const words = normalized.split(/\s+/).filter((word) => word.length > 0);
  if (words.length !== 1) {
    return false;
  }
  const last = words[words.length - 1];
  if (last.length <= 3) {
    return false;
  }
  return BODY_SITE_ADJECTIVE_SUFFIXES.some((suffix) => last.endsWith(suffix));
}

function scoreBodySitePhrase(phrase: string): number {
  const lower = phrase.toLowerCase();
  const words = lower.split(/\s+/).filter((part) => part.length > 0);
  let score = 0;
  if (!Array.from(BODY_SITE_DISPLAY_PENALTY_WORDS).some((word) => lower.includes(word))) {
    score += 3;
  }
  if (!words.some(word => BODY_SITE_PARTITIVE_CONNECTORS.has(word))) {
    score += 1;
  }
  if (words.length <= 2) {
    score += 1;
  }
  if (words.length === 1) {
    score += 0.5;
  }
  score -= words.length * 0.2;
  score -= lower.length * 0.01;
  return score;
}

function pickPreferredBodySitePhrase(
  canonical: string,
  definition: BodySiteDefinition,
  customSiteMap?: Record<string, BodySiteDefinition>
): string | undefined {
  const synonyms = new Set<string>();
  synonyms.add(canonical);

  if (definition.aliases) {
    for (const alias of definition.aliases) {
      const normalizedAlias = normalizeBodySiteKey(alias);
      if (normalizedAlias) {
        synonyms.add(normalizedAlias);
      }
    }
  }

  const defaultSynonyms = DEFAULT_SITE_SYNONYM_KEYS.get(definition);
  if (defaultSynonyms) {
    for (const synonym of defaultSynonyms) {
      synonyms.add(synonym);
    }
  }

  if (customSiteMap) {
    for (const [key, candidate] of objectEntries(customSiteMap)) {
      if (!candidate || candidate !== definition) {
        continue;
      }
      const normalizedKey = normalizeBodySiteKey(key);
      if (normalizedKey) {
        synonyms.add(normalizedKey);
      }
      if (candidate.aliases) {
        for (const alias of candidate.aliases) {
          const normalizedAlias = normalizeBodySiteKey(alias);
          if (normalizedAlias) {
            synonyms.add(normalizedAlias);
          }
        }
      }
    }
  }

  const candidates = Array.from(synonyms).filter(
    (phrase) => phrase && !isAdjectivalSitePhrase(phrase)
  );
  if (!candidates.length) {
    return undefined;
  }

  candidates.sort((a, b) => scoreBodySitePhrase(b) - scoreBodySitePhrase(a));
  const best = candidates[0];
  if (!best) {
    return undefined;
  }
  return normalizeBodySiteKey(best) === canonical ? undefined : best;
}

function normalizeSiteDisplayText(
  text: string,
  customSiteMap?: Record<string, BodySiteDefinition>
): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return trimmed;
  }

  const canonicalInput = normalizeBodySiteKey(trimmed);
  if (!canonicalInput) {
    return trimmed;
  }

  const directDefinition =
    lookupBodySiteDefinition(customSiteMap, canonicalInput) ??
    DEFAULT_BODY_SITE_SNOMED[canonicalInput];
  if (directDefinition) {
    return directDefinition.text ?? canonicalInput;
  }

  const resolvePreferred = (
    canonical: string
  ): { text: string; canonical: string } | undefined => {
    const definition =
      lookupBodySiteDefinition(customSiteMap, canonical) ??
      DEFAULT_BODY_SITE_SNOMED[canonical];
    if (!definition) {
      return undefined;
    }
    const preferred = pickPreferredBodySitePhrase(
      canonical,
      definition,
      customSiteMap
    );
    const textValue = definition.text ?? preferred ?? canonical;
    const normalized = normalizeBodySiteKey(textValue);
    if (!normalized) {
      return undefined;
    }
    return { text: textValue, canonical: normalized };
  };

  const direct = resolvePreferred(canonicalInput);
  if (direct) {
    return direct.text;
  }

  if (isAdjectivalSitePhrase(canonicalInput)) {
    return trimmed;
  }

  const words = canonicalInput.split(/\s+/).filter((word) => word.length > 0);
  // Split words to detect adjectival variants where every prefix word resolves
  // via isAdjectivalSitePhrase/resolvePreferred to the same canonical site as
  // candidatePreferred; prefixMatches means the modifier is redundant anatomy wording.
  for (let index = 1; index < words.length; index += 1) {
    const prefix = words.slice(0, index);
    if (!prefix.every((word) => isAdjectivalSitePhrase(word))) {
      continue;
    }
    const candidateCanonical = words.slice(index).join(" ");
    const candidatePreferred = resolvePreferred(candidateCanonical);
    if (!candidatePreferred) {
      continue;
    }
    const prefixMatches = prefix.every((word) => {
      const normalizedPrefix = resolvePreferred(word);
      return (
        normalizedPrefix !== undefined &&
        normalizedPrefix.canonical === candidatePreferred.canonical
      );
    });
    if (prefixMatches) {
      return candidatePreferred.text;
    }
  }

  return trimmed;
}

/** Articles belong to a nominal constituent, including a spatial target.
 * Callers retain exact whole matches and require recognized remainder meaning. */
export function withoutBodySiteNominalArticles(text: string, determiners = EVENT_ARTICLE_TOKENS): string {
  let nominal = text.trim();
  for (;;) {
    const boundary = nominal.indexOf(" ");
    if (boundary < 0 || !determiners.has(normalizeBodySiteKey(nominal.slice(0, boundary)))) break;
    nominal = nominal.slice(boundary + 1).trim();
  }
  return nominal;
}

/** A partitive whole is a nominal slot. Unlike a flattened locative
 * target it has not already selected its own article complement. */
function partitiveWhole(
  text: string,
  canonical: string,
  customSiteMap?: Record<string, BodySiteDefinition>
): BodySiteNominalFeatures {
  const definition = resolveBodySiteAnatomyDefinition(canonical, customSiteMap);
  if (!definition) {
    const nominal = withoutBodySiteNominalArticles(text);
    if (nominal !== text) {
      const site = resolveBodySiteLexemeMeaning(nominal, customSiteMap);
      if (site?.features.kind === "nominal" && (site.coding || site.definition)) return site.features;
    }
  }
  return buildNominalFeatures(text, canonical, buildBodySiteCoding(definition));
}

function buildNominalFeatures(
  text: string,
  canonical: string,
  coding?: FhirCoding
): BodySiteNominalFeatures {
  const boundary = canonical.indexOf(" ");
  const firstWord = boundary < 0 ? canonical : canonical.slice(0, boundary);
  return {
    kind: "nominal",
    text,
    canonical,
    coding,
    article: firstWord && (BODY_SITE_BARE_NOMINAL_PREFIXES.has(firstWord) ||
      BODY_SITE_POSTPOSITIVE_MODIFIERS.has(firstWord)) ? "bare" : "definite"
  };
}

function canonicalBodySiteLocativeRelation(
  value: string | undefined
): BodySiteLocativeRelation | undefined {
  if (!value) return undefined;
  const canonical = normalizeBodySiteRelation(value);
  return canonical && BODY_SITE_LOCATIVE_RELATIONS.has(canonical as BodySiteLocativeRelation)
    ? canonical as BodySiteLocativeRelation
    : undefined;
}

function matchBodySiteLocativeRelation(
  words: readonly string[],
  start = 0
): { relation: BodySiteLocativeRelation; length: number } | undefined {
  let best: { relation: BodySiteLocativeRelation; length: number } | undefined;
  const phrases = LOCATIVE_PHRASES_BY_FIRST.get(words[start]);
  if (phrases) for (const { parts, canonical } of phrases) {
    if (parts.length <= (best?.length ?? 0) || start + parts.length > words.length) continue;
    if (!parts.every((part, offset) => words[start + offset] === part)) continue;
    const relation = canonicalBodySiteLocativeRelation(canonical);
    if (relation) best = { relation, length: parts.length };
  }
  if (best) return best;
  const relation = canonicalBodySiteLocativeRelation(words[start]);
  return relation ? { relation, length: 1 } : undefined;
}

/** The registered anatomical lexical receiver, not a free symptom string,
 * licenses an adjoining localized spatial prefix and its complete nominal. */
function joinedAnatomicalSite(normalized: string, customSiteMap?: Record<string, BodySiteDefinition>) {
  // A complete registered nominal outranks decomposition. A localized
  // relation must have an actual distinct anatomy as its selected target.
  const joined = joinedBodySiteLocatives(normalized);
  if (joined) {
    let chosen: BodySiteLocativeFeatures | undefined, width = 0;
    for (const [prefix, definition] of joined) {
      if (!definition || prefix.length <= width || !normalized.startsWith(prefix)) continue;
      const rest = normalized.slice(prefix.length).trim();
      const atom = rest && resolveBodySiteAnatomyDefinition(rest, customSiteMap);
      const relation = canonicalBodySiteLocativeRelation(definition.canonical);
      if (!atom || !relation) continue;
      chosen = { kind: "locative", relation, target: buildNominalFeatures(atom.i18n?.en ?? rest, rest, buildBodySiteCoding(atom)) };
      width = prefix.length;
    }
    if (chosen) return chosen;
  }
}

function parseBodySiteFeatures(
  text: string,
  coding?: FhirCoding,
  customSiteMap?: Record<string, BodySiteDefinition>
): BodySiteFeatureStructure {
  const normalized = normalizeBodySiteKey(text);
  return bodySiteStructure(text, normalized, coding, customSiteMap) ??
    buildNominalFeatures(text, normalized, coding ??
      buildBodySiteCoding(resolveBodySiteAnatomyDefinition(normalized, customSiteMap)));
}

/** Relational syntax and licensed article complements outrank a bare nominal. */
function bodySiteStructure(
  text: string,
  normalized: string,
  coding?: FhirCoding,
  customSiteMap?: Record<string, BodySiteDefinition>
): BodySiteFeatureStructure | undefined {
  if (!normalized) return;
  const words = normalized.split(" ");
  const firstWord = words[0];
  // Resolve the complete constituent before selecting nominal/partitive shape.
  // A grammatical article cannot flatten a recognized finer or lateralized site.
  if (!coding && EVENT_ARTICLE_TOKENS.has(firstWord) &&
      !lookupDefinitionForCanonical(normalized, customSiteMap)) {
    const nominal = withoutBodySiteNominalArticles(text);
    if (nominal !== text) {
      const resolved = resolveBodySiteLexemeMeaning(nominal, customSiteMap);
      if (resolved?.coding || resolved?.definition || resolved?.spatialRelation?.targetCoding?.code)
        return resolved.features;
    }
  }
  const firstRelation = matchBodySiteLocativeRelation(words);
  const direct = firstRelation && words.length > firstRelation.length;
  const relation = direct ? firstRelation : BODY_SITE_SPATIAL_HEADS.has(firstWord)
    ? matchBodySiteLocativeRelation(words, 1) : undefined;
  const offset = direct ? 0 : 1;
  if (relation && words.length > offset + relation.length) {
    const targetText = words.slice(offset + relation.length).join(" ");
    const target = parseBodySiteFeatures(targetText, undefined, customSiteMap);
    // A nested locative has already resolved its own determiner. Flatten
    // that relation to the authored nominal without asking for it again.
    return {
      kind: "locative",
      relation: relation.relation,
      target: target.kind === "locative"
        ? buildNominalFeatures(targetText, targetText,
            buildBodySiteCoding(resolveBodySiteAnatomyDefinition(targetText, customSiteMap)))
        : target
    };
  }

  if (
    words.length > 2 &&
    words[1] !== undefined &&
    BODY_SITE_PARTITIVE_CONNECTORS.has(words[1]) &&
    firstWord &&
    BODY_SITE_PARTITIVE_HEADS.has(firstWord)
  ) {
    const wholeText = words.slice(2).join(" ");
    return {
      kind: "partitive",
      canonical: normalized,
      part: firstWord,
      relationKey: firstWord,
      whole: partitiveWhole(wholeText, normalizeBodySiteKey(wholeText), customSiteMap)
    };
  }

  if (
    words.length > 3 &&
    firstWord &&
    BODY_SITE_PARTITIVE_MODIFIERS.has(firstWord) &&
    words[1] !== undefined &&
    BODY_SITE_PARTITIVE_HEADS.has(words[1]) &&
    words[2] !== undefined &&
    BODY_SITE_PARTITIVE_CONNECTORS.has(words[2])
  ) {
    const head = BODY_SITE_PARTITIVE_HEAD_LEMMAS[words[1]] ?? words[1];
    const wholeText = words.slice(3).join(" ");
    return {
      kind: "partitive",
      canonical: normalized,
      part: `${firstWord} ${words[1]}`,
      relationKey: head,
      whole: partitiveWhole(wholeText, normalizeBodySiteKey(wholeText), customSiteMap)
    };
  }

  // A registered finer site can retain its part and coded nominal head
  // without borrowing that head's code for the complete anatomical phrase.
  const partRelation = words.length > 1 ? normalizeBodySiteRelation(firstWord) : undefined;
  const registeredPart = partRelation && BODY_SITE_SPATIAL_RELATION_CODINGS.has(partRelation);
  const directDefinition = words.length > 1 &&
      (registeredPart || BODY_SITE_ATTRIBUTIVE_LATERALITY.has(firstWord))
    ? lookupDefinitionForCanonical(normalized, customSiteMap) : undefined;
  if (directDefinition && !directDefinition.coding?.code && partRelation && registeredPart) {
    const wholeText = words.slice(1).join(" ");
    const wholeCanonical = normalizeBodySiteKey(wholeText);
    const wholeDefinition = lookupDefinitionForCanonical(wholeCanonical, customSiteMap);
    if (wholeDefinition?.coding?.code) return {
      kind: "partitive", canonical: normalized, part: partRelation, relationKey: partRelation,
      whole: partitiveWhole(wholeText, wholeCanonical, customSiteMap),
      attributive: true
    };
  }

  if (
    words.length > 1 &&
    BODY_SITE_ATTRIBUTIVE_LATERALITY.has(firstWord) &&
    !directDefinition?.coding?.code
  ) {
    const wholeText = words.slice(1).join(" ");
    const wholeCanonical = normalizeBodySiteKey(wholeText);
    const wholeDefinition = lookupDefinitionForCanonical(wholeCanonical, customSiteMap);
    const finer = directDefinition && wholeDefinition && !wholeDefinition.coding?.code
      ? parseBodySiteFeatures(wholeText, undefined, customSiteMap) : undefined;
    if (!directDefinition && (wholeDefinition?.coding?.code || wholeDefinition?.routeHint) ||
        finer?.kind === "partitive" && finer.attributive && finer.whole.coding?.code) {
      return {
        kind: "partitive",
        canonical: normalized,
        part: BODY_SITE_ATTRIBUTIVE_LATERALITY.get(firstWord)!,
        relationKey: "side",
        whole: partitiveWhole(wholeText, wholeCanonical, customSiteMap),
        attributive: true
      };
    }
  }

  return undefined;
}

function renderBodySiteObject(features: BodySiteFeatureStructure): string {
  return getInstructionActionLocaleAdapter("en").bodySiteObject!(features);
}

/** Compose resolved modifiers in the selected wording's registered locale.
 * A missing capability leaves the caller's complete authored wording intact. */
export function composeBodySiteNominalModifiers(text: string, modifiers: readonly string[]): string | undefined {
  return getInstructionActionLocaleAdapter(inferMedicationLocale(text))
    .bodySiteNominalModifiers?.(text, modifiers);
}

/** Exact anatomy retains precedence over focus-only modifier inheritance. */
export function resolveBodySiteAnatomyDefinition(
  canonical: string, customSiteMap?: Record<string, BodySiteDefinition>
): BodySiteDefinition | undefined {
  return lookupDefinitionForCanonical(canonical, customSiteMap) ??
    modifiedBodySiteDefinition(canonical, customSiteMap, false)?.definition;
}

/** A coded custom anatomy may omit a hint while retaining its known focus.
 * Uncoded or finer definitions never borrow a whole anatomy's route. */
export function routeHintFromAnatomy(
  definition: BodySiteDefinition | undefined, canonical: string, internal = false
): RouteCode | undefined {
  const direct = (internal ? definition?.internalRouteHint : undefined) ?? definition?.routeHint;
  if (direct || !definition?.coding?.code) return direct;
  const stock = resolveBodySiteAnatomyDefinition(canonical);
  return (internal ? stock?.internalRouteHint : undefined) ?? stock?.routeHint;
}

function resolveFeatureCoding(
  features: BodySiteFeatureStructure,
  customSiteMap?: Record<string, BodySiteDefinition>
): BodySiteCode | undefined {
  if (features.kind === "locative") return resolveFeatureCoding(features.target, customSiteMap);
  const direct = resolveBodySiteAnatomyDefinition(features.canonical, customSiteMap);
  // A registered, deliberately uncoded target stays uncoded. Display wording
  // cannot change that identity or replace a finer coded part with its whole.
  if (direct) return cloneBodySiteCode(direct.coding);
  return cloneBodySiteCode(features.kind === "partitive" ? features.whole.coding : features.coding);
}

function buildSpatialRelation(
  features: BodySiteFeatureStructure,
  sourceText: string,
  customSiteMap?: Record<string, BodySiteDefinition>,
  native = false
): NativeSpatialRelation | undefined {
  switch (features.kind) {
    case "locative": {
      const relationCoding = BODY_SITE_SPATIAL_RELATION_CODINGS.get(features.relation);
      const relation = {
        relationText: features.relation, relationCoding,
        targetText: features.target.kind === "nominal" ? features.target.text : features.target.canonical,
        [spatialTargetPresentation]: features.target,
        targetCoding: resolveFeatureCoding(features.target, customSiteMap),
        sourceText
      };
      return native ? relation : selectedSpatialRelation(relation);
    }
    case "partitive": {
      const relationCoding = BODY_SITE_SPATIAL_RELATION_CODINGS.get(features.relationKey ?? features.part);
      if (!relationCoding) {
        return undefined;
      }
      const definition = features.attributive
        ? lookupDefinitionForCanonical(normalizeBodySiteKey(sourceText), customSiteMap) : undefined;
      return {
        relationText: features.part,
        // A registered uncoded anatomical phrase licenses presentation of its
        // parts, not a new postcoordinated identity for the complete phrase.
        relationCoding: definition && !definition.coding?.code ? undefined : relationCoding,
        targetText: features.whole.text,
        targetCoding: cloneBodySiteCode(features.whole.coding),
        sourceText
      };
    }
    case "nominal":
      return undefined;
  }
}

function inferPreferredPreposition(
  canonical: string,
  features: BodySiteFeatureStructure,
  definition?: BodySiteDefinition
): "to" | "at" | "in" | "into" | undefined {
  if (features.kind === "locative") {
    return undefined;
  }
  const routeHint = definition?.routeHint;
  if (
    routeHint === RouteCode["Topical route"] ||
    routeHint === RouteCode["Transdermal route"]
  ) {
    return "to";
  }
  if (
    routeHint === RouteCode["Per rectum"] ||
    routeHint === RouteCode["Per vagina"] ||
    routeHint === RouteCode["Subcutaneous route"] ||
    routeHint === RouteCode["Intramuscular route"] ||
    routeHint === RouteCode["Intravenous route"] ||
    routeHint === RouteCode["Nasal route"]
  ) {
    return routeHint === RouteCode["Nasal route"] ? "into" : "to";
  }
  const words = canonical.split(/\s+/).filter((word) => word.length > 0);
  for (const word of words) {
    if (OTIC_SITE_WORDS.has(word) || OPHTHALMIC_SITE_WORDS.has(word)) {
      return "in";
    }
    if (NASAL_SITE_WORDS.has(word)) {
      return "into";
    }
  }
  return undefined;
}

function withBodySiteQualifier(
  features: BodySiteFeatureStructure,
  qualifier: BodySiteQualifierFeatures
): BodySiteFeatureStructure {
  return { ...features, qualifier } as BodySiteFeatureStructure;
}

interface BodySiteQualifierMatch {
  relation: string;
  target: "symptom" | "site";
  start: number;
  end: number;
}

interface BodySiteQualifierMatcher {
  relation: string;
  target: "symptom" | "site";
  marker: string;
}

const BODY_SITE_QUALIFIER_MATCHERS: readonly BodySiteQualifierMatcher[] = (() => {
  const matchers: BodySiteQualifierMatcher[] = [];
  const seen = new Set<string>();
  for (const definition of listBodySiteRelationDefinitions()) {
    const target = definition.grammar.qualifierTarget;
    if (!target) continue;
    const surfaces = [
      definition.canonical,
      ...definition.aliases,
      ...objectEntries(definition.realization).map(([, value]) => value?.surface)
    ];
    for (const surface of surfaces) {
      const normalizedSurface = surface ? normalizeBodySiteKey(surface) : "";
      if (!normalizedSurface) continue;
      const key = `${definition.canonical}|${target}|${normalizedSurface}`;
      if (seen.has(key)) continue;
      seen.add(key);
      matchers.push({
        relation: definition.canonical,
        target,
        marker: ` ${normalizedSurface} `
      });
    }
  }
  return matchers.sort((left, right) => right.marker.length - left.marker.length);
})();

function matchBodySiteQualifier(lookupCanonical: string): BodySiteQualifierMatch | undefined {
  let best: BodySiteQualifierMatch | undefined;
  for (const matcher of BODY_SITE_QUALIFIER_MATCHERS) {
    const index = lookupCanonical.lastIndexOf(matcher.marker);
    if (index <= 0 || index + matcher.marker.length >= lookupCanonical.length) continue;
    const candidate: BodySiteQualifierMatch = {
      relation: matcher.relation,
      target: matcher.target,
      start: index,
      end: index + matcher.marker.length
    };
    if (!best || candidate.start > best.start ||
        candidate.start === best.start && candidate.end > best.end) best = candidate;
  }
  return best;
}

/** One lexical interpretation for standalone and clause-level site predicates.
 * Introducers and terminology are resolved here once, never in FHIR lowering.
 * @param text Predicate surface text, excluding the relation marker.
 * @param range Optional original-source span owned by the lexical sign.
 */
export function resolveBodySiteRestrictionPredicate(text: string, range: TextRange): BodySiteRestrictionPredicate & { range: TextRange };
export function resolveBodySiteRestrictionPredicate(text: string, range?: TextRange): BodySiteRestrictionPredicate;
export function resolveBodySiteRestrictionPredicate(text: string, range?: TextRange): BodySiteRestrictionPredicate {
  const words = text.trim().split(/\s+/u);
  const normalized = words.join(" ").toLowerCase();
  const lexical = SITE_RESTRICTION_PREDICATES.get(normalized);
  const introducer = SITE_RESTRICTION_PREDICATE_INTRODUCERS.find(entry =>
    entry.parts.length < words.length && entry.parts.every((part, index) => words[index].toLowerCase() === part));
  const focusText = introducer ? words.slice(introducer.parts.length).join(" ") : undefined;
  const symptom = resolveSymptomDefinition(focusText ?? normalized);
  return {
    text,
    lemma: lexical?.lemma ?? symptom?.text?.trim().toLowerCase() ?? symptom?.coding?.display?.trim().toLowerCase(),
    form: lexical?.form ?? introducer?.form ?? "raw",
    focusText,
    ...(range ? { range: { ...range } } : {})
  };
}

/** Construct the same typed relative clause for either entrypoint. Full-SIG
 * attachment remains the HPSG head-adjunct construction's responsibility.
 * @param predicate Already interpreted lexical predicate.
 * @param markerRange Original span of the relative marker.
 * @param sourceText Original complete relative clause, when available.
 */
export function formBodySiteRestriction(
  predicate: BodySiteRestrictionPredicate, markerRange?: TextRange, sourceText?: string
): BodySiteRestriction {
  const range = markerRange && predicate.range
    ? { start: Math.min(markerRange.start, predicate.range.start), end: Math.max(markerRange.end, predicate.range.end) }
    : undefined;
  return {
    relation: "where", sourceText: sourceText ?? `where ${predicate.text}`,
    ...(range ? { range } : {}),
    ...(markerRange ? { markerRange: { ...markerRange } } : {}),
    predicate: { ...predicate, ...(predicate.range ? { range: { ...predicate.range } } : {}) }
  };
}

/** Realize a typed restriction by lexical identity, never by re-parsing prose.
 * @param restriction Typed site-local relative clause.
 * @param locale Registered output locale.
 */
export function realizeBodySiteRestriction(restriction: BodySiteRestriction, locale: string): string | undefined {
  const predicate = restriction.predicate;
  const lexical = predicate.lemma ? SITE_RESTRICTION_PREDICATES_BY_LEMMA.get(predicate.lemma) : undefined;
  const symptom = predicate.lemma ? resolveSymptomDefinition(predicate.lemma) : undefined;
  const relation = getBodySiteRelationRealization(restriction.relation, locale)?.surface ?? restriction.relation;
  return getInstructionActionLocaleAdapter(locale).bodySiteRestriction?.({
    restriction, relation,
    predicateTranslation: localizedValue(lexical?.i18n, locale),
    conditionTranslation: localizedValue(symptom?.conditionI18n, locale),
    symptomTranslation: localizedValue(symptom?.i18n, locale)
  });
}

function resolveQualifiedBodySite(
  lookupCanonical: string,
  customSiteMap: Record<string, BodySiteDefinition> | undefined,
  context: BodySitePhraseContext | undefined,
  deferred: boolean
): ResolvedBodySitePhrase | undefined {
  const match = matchBodySiteQualifier(lookupCanonical);
  if (!match) return undefined;
  const base = bodySitePhrase(lookupCanonical.slice(0, match.start), customSiteMap, context, deferred);
  if (!base) return undefined;
  const targetText = lookupCanonical.slice(match.end);
  const realization = getBodySiteRelationRealization(match.relation, "en");
  if (!realization) return undefined;

  if (match.target === "symptom") {
    // This standalone API receives a normalized lookup phrase. Do not label
    // normalized offsets as original-source spans; the full HPSG token path
    // supplies exact ranges through the same shared constructor.
    const predicate = resolveBodySiteRestrictionPredicate(targetText);
    const symptom = predicate.lemma ? resolveSymptomDefinition(predicate.lemma) : undefined;
    const lexical = predicate.lemma ? SITE_RESTRICTION_PREDICATES_BY_LEMMA.get(predicate.lemma) : undefined;
    const restriction = formBodySiteRestriction(predicate, undefined, lookupCanonical.slice(match.start + 1));
    const relative = deferred ? restriction.sourceText : realizeBodySiteRestriction(restriction, "en") ?? restriction.sourceText;
    // Existing qualifier consumers receive a view of the shared predicate,
    // not a second recognizer or a competing clinical interpretation.
    const qualifier: BodySiteQualifierFeatures = {
      kind: "symptom", relation: match.relation, text: targetText,
      canonical: predicate.lemma ?? targetText,
      coding: symptom?.coding ? { ...symptom.coding } : undefined,
      i18n: { en: predicate.focusText ?? predicate.text, ...(lexical?.i18n ?? {}),
        ...(symptom?.i18n ?? {}), ...(symptom?.conditionI18n ?? {}) }
    };
    return {
      ...base, lookupCanonical,
      resolutionCanonical: `${base.resolutionCanonical} ${match.relation} ${qualifier.canonical}`,
      canonical: `${base.canonical} ${match.relation} ${qualifier.canonical}`,
      displayText: `${base.displayText} ${relative}`,
      features: withBodySiteQualifier(base.features, qualifier),
      restrictions: [...(base.restrictions ?? []), restriction],
      englishObjectText: `${base.englishObjectText} ${relative}`,
      ...(deferred ? { englishObjectWording: [...(base.englishObjectWording ?? [base.englishObjectText]), restriction] } : {})
    };
  }

  const target = bodySitePhrase(targetText, customSiteMap, context, deferred);
  if (!target) return undefined;
  if (base.resolutionCanonical === target.resolutionCanonical) return base;
  if (!(base.coding || base.definition || base.spatialRelation)) return undefined;
  if (!(target.coding || target.definition || target.spatialRelation)) return undefined;
  const qualifier: BodySiteQualifierFeatures = {
    kind: "site", relation: match.relation, text: target.displayText,
    targetText: target.displayText,
    targetCoding: target.coding ? { ...target.coding } : undefined
  };
  return {
    ...base,
    lookupCanonical,
    resolutionCanonical: `${base.resolutionCanonical} ${match.relation} ${target.resolutionCanonical}`,
    canonical: `${base.canonical} ${match.relation} ${target.canonical}`,
    displayText: `${base.displayText} ${realization.surface} ${target.displayText}`,
    features: withBodySiteQualifier(base.features, qualifier),
    englishObjectText: `${base.englishObjectText} ${realization.surface} ${target.englishObjectText}`,
    ...(deferred && (base.englishObjectWording || target.englishObjectWording) ? { englishObjectWording: [
      ...(base.englishObjectWording ?? [base.englishObjectText]), realization.surface,
      ...(target.englishObjectWording ?? [target.englishObjectText])
    ] } : {})
  };
}

export function resolveBodySitePhrase(
  text: string, customSiteMap?: Record<string, BodySiteDefinition>, context?: BodySitePhraseContext
): ResolvedBodySitePhrase | undefined {
  return bodySitePhrase(text, customSiteMap, context, false);
}

/** The native chart receives the same typed anatomy without provider wording. */
export function resolveBodySitePhraseMeaning(
  text: string, customSiteMap?: Record<string, BodySiteDefinition>, context?: BodySitePhraseContext
): ResolvedBodySitePhrase | undefined {
  return bodySitePhrase(text, customSiteMap, context, true);
}

function bodySitePhrase(
  text: string, customSiteMap: Record<string, BodySiteDefinition> | undefined,
  context: BodySitePhraseContext | undefined, deferred: boolean
): ResolvedBodySitePhrase | undefined {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (!trimmed) {
    return undefined;
  }
  const lookupCanonical = normalizeBodySiteKey(trimmed);
  const qualified = resolveQualifiedBodySite(lookupCanonical, customSiteMap, context, deferred);
  if (qualified) return qualified;
  return bodySiteLexeme(trimmed, customSiteMap, context, false, deferred);
}

/** Anatomical vocabulary lookup only. Full-SIG lexical rules use this entrypoint
 * so a lexical site cannot independently absorb a relative clause.
 * @param text Anatomical constituent selected by the caller's grammar.
 * @param customSiteMap Registered anatomy and custom terminology.
 * @param context Contextual anatomy/terminal-modifier lookup options.
 */
export function resolveBodySiteLexeme(
  text: string, customSiteMap?: Record<string, BodySiteDefinition>, context?: BodySitePhraseContext,
  requireDefinition = false
): ResolvedBodySitePhrase | undefined {
  return bodySiteLexeme(text, customSiteMap, context, requireDefinition, false);
}

/** Match the same anatomy for native grammar without realizing its object label. */
export function resolveBodySiteLexemeMeaning(
  text: string, customSiteMap?: Record<string, BodySiteDefinition>, context?: BodySitePhraseContext,
  requireDefinition = false
): ResolvedBodySitePhrase | undefined {
  return bodySiteLexeme(text, customSiteMap, context, requireDefinition, true);
}

/** Extent of an already selected Site abbreviation with its local focus.
 * A conditional marker cannot supply a postpositive anatomical modifier. */
export function siteAbbreviationEnd(parts: readonly import("./lexer/token-types").LexToken[], start: number, end: number,
  available?: (index: number) => boolean): number {
  let cursor = start + 1;
  while (cursor < end && BODY_SITE_POSTPOSITIVE_MODIFIERS.has(normalizeTokenLower(parts[cursor])) &&
      (!available || available(cursor))) cursor++;
  return cursor;
}

/** A detached suffix can only complete an exact lexical site. */
export function suffixedSiteAt(parts: readonly import("./lexer/token-types").LexToken[], organ: number,
  start: number, limit: number, map?: Record<string, BodySiteDefinition>) {
  const length = parts[start]?.siteSuffixLength;
  if (!length || start + length > limit || organ < 0) return;
  let name = parts[organ].original;
  for (let i = start; i < start + length; i++) name += parts[i].original;
  const definition = resolveBodySiteLexemeMeaning(name, map, undefined, true)?.definition;
  if (definition) return { name, definition, length };
}

function bodySiteLexeme(
  text: string, customSiteMap: Record<string, BodySiteDefinition> | undefined,
  context: BodySitePhraseContext | undefined, requireDefinition: boolean, deferred: boolean
): ResolvedBodySitePhrase | undefined {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (!trimmed) return undefined;
  const lookupCanonical = normalizeBodySiteKey(trimmed);
  const contextualCanonical = resolveContextualBodySiteAlias(lookupCanonical, context);
  // A single atom cannot inherit an anatomical head from a second
  // constituent. A contextual alias or authored focus substitution can
  // still expand the display, so keep those in the ordinary resolution.
  if (requireDefinition && !customSiteMap && !contextualCanonical &&
      !trimmed.includes(" ") && !lookupCanonical.includes(" ") &&
      !lookupDefinitionForCanonical(lookupCanonical)) {
    const tokens = context?.nominalTokens;
    if (!tokens?.length || !BODY_SITE_POSTPOSITIVE_MODIFIERS.has(normalizeTokenLower(tokens[tokens.length - 1])))
      return undefined;
  }
  const displaySourceText = contextualCanonical ?? trimmed;
  const displayText = normalizeSiteDisplayText(displaySourceText, customSiteMap);
  const canonical = normalizeBodySiteKey(displayText);
  const directDefinition =
    lookupBodySiteDefinition(customSiteMap, lookupCanonical) ??
    (contextualCanonical
      ? lookupBodySiteDefinition(customSiteMap, contextualCanonical)
      : undefined) ??
    (contextualCanonical ? DEFAULT_BODY_SITE_SNOMED[contextualCanonical] : undefined) ??
    DEFAULT_BODY_SITE_SNOMED[lookupCanonical] ??
    lookupBodySiteDefinition(customSiteMap, canonical) ??
    DEFAULT_BODY_SITE_SNOMED[canonical] ??
    coordinatedLateralityDefinition(lookupCanonical, customSiteMap);
  if (!directDefinition) {
    // Only a governed destination or its coded label licenses the wider
    // determiner class. Avoid rendering speculative opaque complements.
    const nominal = withoutBodySiteNominalArticles(trimmed, context?.allowSiteDeterminer ? SITE_FILLERS : EVENT_ARTICLE_TOKENS);
    if (nominal !== trimmed) {
      const resolved = bodySiteLexeme(nominal, customSiteMap, context, Boolean(context?.allowSiteDeterminer), deferred);
      if (resolved?.coding || resolved?.definition || resolved?.spatialRelation?.targetCoding?.code) return {
        ...resolved, lookupCanonical,
        spatialRelation: resolved.spatialRelation ? { ...resolved.spatialRelation, sourceText: trimmed } : undefined
      };
    }
  }
  // A registered whole constituent may itself be partitive. The modifier
  // reader owns terminal focus licensing after exact definition precedence.
  const terminal = directDefinition ? undefined
    : modifiedBodySiteDefinition(canonical, customSiteMap, Boolean(context?.allowTerminalModifierInheritance), context?.nominalTokens);
  const baseDefinition = directDefinition ?? terminal?.definition;
  const finalDisplayText = directDefinition?.text ?? displayText;
  // The same analysis determines inheritance and realizes uncoded sites.
  // Reopening the target here duplicates every nested article complement.
  let inheritedDefinition: BodySiteDefinition | undefined;
  let candidateFeatures: BodySiteFeatureStructure | undefined;
  if (!baseDefinition) {
    candidateFeatures = (context?.nominalTokens?.length ? joinedAnatomicalSite(canonical, customSiteMap) : undefined) ??
      parseBodySiteFeatures(finalDisplayText, undefined, customSiteMap);
    if (candidateFeatures.kind === "partitive" && candidateFeatures.attributive) {
      inheritedDefinition = lookupDefinitionForCanonical(candidateFeatures.whole.canonical, customSiteMap);
    }
  }
  const definition = baseDefinition ?? inheritedDefinition;
  if (requireDefinition && !customSiteMap && !definition) return undefined;
  const attributive = lookupDefinitionForCanonical(lookupCanonical, customSiteMap)
    ? undefined : clinicalAttributiveSiteHeads(canonical, customSiteMap);
  const focus = terminal?.modifiers.length && definition?.i18n ? {
    head: definition.i18n, canonical: terminal.canonical, modifiers: terminal.modifiers,
    preserveOrder: terminal.modifiers.length > 1 &&
      !terminal.modifiers.some(word => BODY_SITE_POSTPOSITIVE_MODIFIERS.has(word))
  } : undefined;
  const nominalWording = attributive || focus
    ? { canonical, source: finalDisplayText, attributive, focus } : undefined;
  const coding = buildBodySiteCoding(definition);
  const features = candidateFeatures && !coding ? candidateFeatures
    : parseBodySiteFeatures(finalDisplayText, coding, customSiteMap);
  // The exact registered nominal can provide English wording without replacing
  // its authored target text or a caller's English synonym. Opaque longer labels
  // and independently supplied coding never enter this selected lexical path.
  const englishNominal = directDefinition?.i18n?.en;
  const englishFeatures = englishNominal && features.kind === "nominal" &&
    inferMedicationLocale(finalDisplayText) !== "en"
    ? { ...features, text: englishNominal } : features;
  const spatialRelation =
    definition?.spatialRelation ??
    buildSpatialRelation(features, finalDisplayText, customSiteMap, deferred);

  return {
    lookupCanonical,
    resolutionCanonical: contextualCanonical ?? terminal?.canonical ?? lookupCanonical,
    canonical: normalizeBodySiteKey(finalDisplayText) || canonical,
    displayText: finalDisplayText,
    coding,
    spatialRelation,
    definition,
    features,
    englishObjectText: deferred ? (englishNominal ?? finalDisplayText) : renderBodySiteObject(englishFeatures),
    ...(deferred ? { englishObjectWording: [{ kind: "site-object", features: englishFeatures } as const] } : {}),
    siteI18n: !deferred && nominalWording ? selectedNominalSiteLabels(nominalWording) : undefined,
    ...(deferred && nominalWording ? { nominalWording } : {}),
    nominalModifiers: terminal?.modifiers.length ? terminal.modifiers : undefined,
    preferredPreposition: inferPreferredPreposition(
      normalizeBodySiteKey(finalDisplayText) || canonical,
      features,
      definition
    )
  };
}
