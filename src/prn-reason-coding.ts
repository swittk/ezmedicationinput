import { collectParsedBodySiteCandidates } from "./body-site-resolution";
import { resolveBodySiteAnatomyDefinition } from "./body-site-grammar";
import { DEFAULT_BODY_SITE_SNOMED_SOURCE } from "./maps";
import { codingSystemWithSnomedDefault } from "./snomed";
import { parseBodySiteSpatialRelationExtension } from "./body-site-spatial";
import { cloneExtensions, clonePrimitiveElement, getPrimitiveTranslations } from "./fhir-translations";
import {
  buildSnomedFindingSiteCoding,
  hasSnomedFindingSitePostcoordination
} from "./snomed-postcoordination";
import {
  DEFAULT_SYMPTOM_DEFINITIONS as DEFAULT_PRN_REASON_DEFINITIONS,
  DEFAULT_SYMPTOM_ENTRIES as DEFAULT_PRN_REASON_ENTRIES,
  normalizeSymptomKey as normalizePrnReasonKey,
  buildCombinedPrnReasonCanonical, collectPrnReasonLookupCanonicals, matchPrnReasonSelection
} from "./symptom-terminology";
import { ParserState } from "./parser-state";
import {
  CanonicalPrnReasonExpr,
  FhirCoding,
  ParseOptions,
  PrnReasonDefinition,
  PrnReasonLookupRequest,
  PrnReasonSuggestion,
  PrnReasonSuggestionsResult,
  RouteCode
} from "./types";
import { arrayIncludes } from "./utils/array";
import { objectEntries } from "./utils/object";
import { lexInput } from "./lexer/lex";
import { ACTION_COORDINATION_CONNECTORS } from "./hpsg/lexical-classes";

const SNOMED_SYSTEM = "http://snomed.info/sct";

const GENERIC_ITCH_REASON_TERMS = new Set<string>();
for (const entry of DEFAULT_PRN_REASON_ENTRIES) {
  if (entry.definition.coding?.code !== "418363000") continue;
  for (const term of entry.terms) {
    const normalized = normalizePrnReasonKey(term);
    if (normalized) GENERIC_ITCH_REASON_TERMS.add(normalized);
  }
}


const OPHTHALMIC_ROUTE_CODES = new Set<RouteCode>([
  RouteCode["Ophthalmic route"],
  RouteCode["Ocular route (qualifier value)"],
  RouteCode["Intravitreal route (qualifier value)"]
]);

// Reuse declared anatomy identity, never a coding's display or a substring of
// its surface. Registered eyebrow anatomy remains distinct from ocular sites.
const OPHTHALMIC_SITE_CODES = new Set<string>();
for (const { definition } of DEFAULT_BODY_SITE_SNOMED_SOURCE) {
  const coding = definition.coding;
  if (coding?.code && codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM &&
      definition.routeHint !== undefined && OPHTHALMIC_ROUTE_CODES.has(definition.routeHint)) {
    OPHTHALMIC_SITE_CODES.add(coding.code);
  }
}

/**
 * Resolves parsed PRN reason text against SNOMED dictionaries and synchronous
 * callbacks, applying the best match to the in-progress parse result.
 */
export function applyPrnReasonCoding(
  internal: ParserState,
  options?: ParseOptions
): void {
  runPrnReasonResolutionSync(internal, options);
}

export async function applyPrnReasonCodingAsync(
  internal: ParserState,
  options?: ParseOptions
): Promise<void> {
  await runPrnReasonResolutionAsync(internal, options);
}

/** Exact definition wording can own its identical qualified Coding display.
 * Apply this before inference, which preserves reason text separately from the
 * newly located Coding and must never acquire a bare-focus translation. */
function selectedDefinitionCodingTranslation(
  definition: (PrnReasonDefinition & { reasonTextOnly?: boolean }) | undefined
): (PrnReasonDefinition & { reasonTextOnly?: boolean }) | undefined {
  const coding = definition?.coding;
  if (!definition?.i18n || definition.reasonTextOnly || coding?.i18n || !coding?.code ||
      codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM ||
      !hasSnomedFindingSitePostcoordination(coding.code) ||
      !coding.display ||
      normalizePrnReasonKey(definition.text ?? coding.display) !== normalizePrnReasonKey(coding.display)) return definition;
  return { ...definition, coding: { ...coding,
    i18n: coding._display ? getPrimitiveTranslations(coding._display, definition.i18n) : definition.i18n } };
}

function buildPostcoordinatedPrnReasonDefinition(
  request: PrnReasonLookupRequest,
  definition: PrnReasonDefinition | undefined,
  hasExactCombinedDefinition: boolean,
  definitionOrigin: "stock" | "caller" = "stock"
): PrnReasonDefinition | undefined {
  if (
    hasExactCombinedDefinition ||
    !definition?.coding?.code ||
    hasSnomedFindingSitePostcoordination(definition.coding.code) ||
    !request.headCanonical ||
    (!request.locativeSiteCanonical && !request.locativeSiteCoding?.code)
  ) {
    return selectedDefinitionCodingTranslation(definition);
  }

  const coding = buildSnomedFindingSiteCoding({
    focusCoding: definition.coding,
    siteCoding: request.locativeSiteCoding,
    display: request.text,
    spatialRelation: request.locativeSiteSpatialRelation
  }) ?? (definitionOrigin === "caller" ? definition.coding : {
    // The known focus code can remain partial when its authored site is opaque.
    // Suppress stock fallback wording, but retain caller-owned Coding metadata.
    ...definition.coding,
    display: undefined,
    _display: undefined,
    i18n: undefined
  });

  return {
    ...definition,
    // A focus-only label does not translate the complete finding and its site.
    // Exact combined/provider definitions return above and retain their wording.
    i18n: undefined,
    conditionI18n: undefined,
    coding
  };
}

function lookupPrnReasonDefinition(
  map: Record<string, PrnReasonDefinition> | undefined,
  canonical: string | string[]
): PrnReasonDefinition | undefined {
  if (!map) {
    return undefined;
  }
  const canonicals = Array.isArray(canonical)
    ? canonical.map((value) => normalizePrnReasonKey(value)).filter(Boolean) as string[]
    : [normalizePrnReasonKey(canonical)].filter(Boolean) as string[];
  for (const key of canonicals) {
    const direct = map[key];
    if (direct) {
      return direct;
    }
  }
  for (const [key, definition] of objectEntries(map)) {
    const normalizedKey = normalizePrnReasonKey(key);
    if (arrayIncludes(canonicals, normalizedKey)) {
      return definition;
    }
    if (definition.aliases) {
      for (const alias of definition.aliases) {
        if (arrayIncludes(canonicals, normalizePrnReasonKey(alias))) {
          return definition;
        }
      }
    }
    for (const localized of [definition.i18n, definition.conditionI18n]) {
      if (!localized) continue;
      for (const [, label] of objectEntries(localized)) {
        if (label && arrayIncludes(canonicals, normalizePrnReasonKey(label))) {
          return definition;
        }
      }
    }
  }
  return undefined;
}

function lookupConfiguredPrnReasonDefinition(
  options: ParseOptions | undefined,
  canonical: string | string[]
): PrnReasonDefinition | undefined {
  return lookupPrnReasonDefinition(options?.prnReasonMap, canonical) ??
    lookupPrnReasonDefinition(options?.symptomMap, canonical);
}

function lookupDefaultPrnReasonDefinition(
  canonical: string | string[]
): PrnReasonDefinition | undefined {
  const canonicals = Array.isArray(canonical)
    ? canonical.map((value) => normalizePrnReasonKey(value)).filter(Boolean) as string[]
    : [normalizePrnReasonKey(canonical)].filter(Boolean) as string[];
  for (const normalized of canonicals) {
    const definition = DEFAULT_PRN_REASON_DEFINITIONS[normalized];
    if (definition) {
      return definition;
    }
  }
  return undefined;
}

function inferSiteSpecificPrnReasonDefinition(
  internal: ParserState,
  request: PrnReasonLookupRequest,
  options?: ParseOptions
): PrnReasonDefinition | undefined {
  const normalizedRequest = normalizePrnReasonKey(request.text);
  if (!normalizedRequest || !GENERIC_ITCH_REASON_TERMS.has(normalizedRequest)) {
    return undefined;
  }

  const selectedCoding = internal.siteCoding;
  if ((internal.routeCode !== undefined && OPHTHALMIC_ROUTE_CODES.has(internal.routeCode)) ||
      (selectedCoding?.code && codingSystemWithSnomedDefault(selectedCoding) === SNOMED_SYSTEM &&
        OPHTHALMIC_SITE_CODES.has(selectedCoding.code))) {
    return lookupDefaultPrnReasonDefinition("eye itch");
  }

  const siteCandidates = collectParsedBodySiteCandidates(internal);
  for (const siteCanonical of siteCandidates.canonicals) {
    const declared = resolveBodySiteAnatomyDefinition(siteCanonical, options?.siteCodeMap);
    const stock = options?.siteCodeMap
      ? resolveBodySiteAnatomyDefinition(siteCanonical) : declared;
    const coding = declared?.coding;
    // A default site-specific symptom may use only agreeing registered
    // anatomy. Selected/provider identity outranks an incidental label.
    if (!declared || !coding?.code || coding.code !== stock?.coding?.code ||
        codingSystemWithSnomedDefault(coding) !== codingSystemWithSnomedDefault(stock.coding) ||
        selectedCoding?.code && (coding.code !== selectedCoding.code ||
          codingSystemWithSnomedDefault(coding) !== codingSystemWithSnomedDefault(selectedCoding))) continue;
    if (declared.routeHint !== undefined && OPHTHALMIC_ROUTE_CODES.has(declared.routeHint)) {
      return lookupDefaultPrnReasonDefinition("eye itch");
    }
    const exactDefinition = lookupDefaultPrnReasonDefinition(siteCanonical + " itch");
    if (exactDefinition) {
      return selectedDefinitionCodingTranslation(exactDefinition);
    }
  }

  const siteCoding = siteCandidates.codings[0];
  if (!siteCoding?.code) {
    return undefined;
  }
  const syntheticRequest: PrnReasonLookupRequest = {
    ...request,
    headCanonical: normalizePrnReasonKey("itch"),
    locativeSiteCanonical: siteCandidates.canonicals[0],
    locativeSiteCoding: siteCoding,
    locativeSiteSpatialRelation: internal.siteSpatialRelation ?? internal.siteLookupRequest?.spatialRelation
  };
  const focus = lookupDefaultPrnReasonDefinition("itch");
  const located = buildPostcoordinatedPrnReasonDefinition(syntheticRequest, focus, false);
  if (!located || !focus) return located;
  // Here the location is inherited; the authored reason can still be exactly
  // the selected focus label. Preserve translations of that source text while
  // the existing typed finding retains its site. Qualified aliases keep their
  // complete wording and never acquire a bare-focus translation.
  const labels = [focus.text, focus.coding?.display,
    ...objectEntries(focus.i18n ?? {}).map(([, value]) => value)];
  if (!labels.some(label => label && normalizePrnReasonKey(label) === normalizedRequest)) return located;
  // These labels name the authored reason. A refused finding-site
  // association must not promote them to a bare focus Coding.
  const reason = { ...located, i18n: focus.i18n, reasonTextOnly: true };
  return reason;
}

function applyPrnReasonDefinition(
  internal: ParserState,
  definition: PrnReasonDefinition
) {
  const coding = definition.coding;
  internal.asNeededReasonCoding = codingFromPrnDefinition(definition);
  if (internal.primaryClause.prn?.reason)
    internal.primaryClause.prn.reason.i18n = definition.i18n;
  const spatialRelation = parseBodySiteSpatialRelationExtension(coding);
  if (spatialRelation && internal.primaryClause.prn?.reason)
    internal.primaryClause.prn.reason.spatialRelation = spatialRelation;
  if (definition.text && !internal.asNeededReason) {
    internal.asNeededReason = definition.text;
  }
}

function createPrnReasonLookupRequestFromText(
  internal: ParserState,
  text: string
): PrnReasonLookupRequest {
  const normalized = text.toLowerCase();
  const canonical = normalizePrnReasonKey(text);
  return {
    originalText: text,
    text,
    normalized,
    canonical: canonical ?? "",
    headCanonical: undefined,
    locativeSiteCanonical: undefined,
    locativeSiteCoding: undefined,
    isProbe: false,
    inputText: internal.input,
    sourceText: text,
    range: undefined
  };
}

function resolvePrnReasonDefinitionSyncForRequest(
  internal: ParserState,
  request: PrnReasonLookupRequest,
  options?: ParseOptions
): PrnReasonDefinition | undefined {
  const selection = matchPrnReasonSelection(options?.prnReasonSelections, request)?.resolution;
  if (selection) {
    return selectedDefinitionCodingTranslation(selection);
  }
  const canonicals = collectPrnReasonLookupCanonicals(request);
  const exactCustomDefinition = lookupConfiguredPrnReasonDefinition(options, request.canonical);
  const exactDefaultDefinition = lookupDefaultPrnReasonDefinition(request.canonical);
  const combinedCanonical = buildCombinedPrnReasonCanonical(request);
  const hasExactCombinedDefinition = Boolean(
    exactCustomDefinition ||
    exactDefaultDefinition ||
    (combinedCanonical && (
      lookupConfiguredPrnReasonDefinition(options, combinedCanonical) ||
      lookupDefaultPrnReasonDefinition(combinedCanonical)
    ))
  );
  const customDefinition = lookupConfiguredPrnReasonDefinition(options, canonicals);
  if (customDefinition) {
    return buildPostcoordinatedPrnReasonDefinition(
      request,
      customDefinition,
      hasExactCombinedDefinition,
      "caller"
    );
  }
  const inferredDefinition = inferSiteSpecificPrnReasonDefinition(internal, request, options);
  if (inferredDefinition) {
    return inferredDefinition;
  }
  for (const resolver of toArray(options?.prnReasonResolvers)) {
    const result = resolver(request);
    if (isPromise(result)) {
      throw new Error(
        "PRN reason resolver returned a Promise; use parseSigAsync for asynchronous PRN reason resolution."
      );
    }
    if (result) {
      return selectedDefinitionCodingTranslation(result);
    }
  }
  return buildPostcoordinatedPrnReasonDefinition(
    request,
    lookupDefaultPrnReasonDefinition(canonicals),
    hasExactCombinedDefinition
  );
}

async function resolvePrnReasonDefinitionAsyncForRequest(
  internal: ParserState,
  request: PrnReasonLookupRequest,
  options?: ParseOptions
): Promise<PrnReasonDefinition | undefined> {
  const selection = matchPrnReasonSelection(options?.prnReasonSelections, request)?.resolution;
  if (selection) {
    return selectedDefinitionCodingTranslation(selection);
  }
  const canonicals = collectPrnReasonLookupCanonicals(request);
  const exactCustomDefinition = lookupConfiguredPrnReasonDefinition(options, request.canonical);
  const exactDefaultDefinition = lookupDefaultPrnReasonDefinition(request.canonical);
  const combinedCanonical = buildCombinedPrnReasonCanonical(request);
  const hasExactCombinedDefinition = Boolean(
    exactCustomDefinition ||
    exactDefaultDefinition ||
    (combinedCanonical && (
      lookupConfiguredPrnReasonDefinition(options, combinedCanonical) ||
      lookupDefaultPrnReasonDefinition(combinedCanonical)
    ))
  );
  const customDefinition = lookupConfiguredPrnReasonDefinition(options, canonicals);
  if (customDefinition) {
    return buildPostcoordinatedPrnReasonDefinition(
      request,
      customDefinition,
      hasExactCombinedDefinition,
      "caller"
    );
  }
  const inferredDefinition = inferSiteSpecificPrnReasonDefinition(internal, request, options);
  if (inferredDefinition) {
    return inferredDefinition;
  }
  for (const resolver of toArray(options?.prnReasonResolvers)) {
    const result = await resolver(request);
    if (result) {
      return selectedDefinitionCodingTranslation(result);
    }
  }
  return buildPostcoordinatedPrnReasonDefinition(
    request,
    lookupDefaultPrnReasonDefinition(canonicals),
    hasExactCombinedDefinition
  );
}

function splitCoordinatedPrnReasonText(text: string): string[] | undefined {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return undefined;
  const tokens = lexInput(trimmed);
  const boundaries = tokens.filter((token) =>
    ACTION_COORDINATION_CONNECTORS.has(token.canonical ?? token.lower)
  );
  if (boundaries.length) {
    const parts: string[] = [];
    let cursor = 0;
    for (const boundary of boundaries) {
      const part = trimmed.slice(cursor, boundary.sourceStart).trim();
      if (part) parts.push(part);
      cursor = boundary.sourceEnd;
    }
    const tail = trimmed.slice(cursor).trim();
    if (tail) parts.push(tail);
    if (parts.length > 1) return parts;
  }
  for (const pattern of [/\s*\/\s*/, /\s*,\s*/]) {
    const parts = trimmed.split(pattern).map((part) => part.trim()).filter(Boolean);
    if (parts.length > 1) return parts;
  }
  return undefined;
}

function maybeApplyCoordinatedPrnReasonsSync(
  internal: ParserState,
  options?: ParseOptions
): void {
  const text = internal.asNeededReason;
  if (!text || internal.asNeededReasonCoding) {
    return;
  }
  const parts = splitCoordinatedPrnReasonText(text);
  if (!parts || parts.length < 2) {
    return;
  }
  const reasons = [];
  for (const part of parts) {
    const request = createPrnReasonLookupRequestFromText(internal, part);
    const definition = resolvePrnReasonDefinitionSyncForRequest(internal, request, options);
    reasons.push({
      text: part,
      i18n: definition?.i18n,
      coding: codingFromPrnDefinition(definition)
    });
  }
  internal.asNeededReasons = reasons;
}

async function maybeApplyCoordinatedPrnReasonsAsync(
  internal: ParserState,
  options?: ParseOptions
): Promise<void> {
  const text = internal.asNeededReason;
  if (!text || internal.asNeededReasonCoding) {
    return;
  }
  const parts = splitCoordinatedPrnReasonText(text);
  if (!parts || parts.length < 2) {
    return;
  }
  const reasons = [];
  for (const part of parts) {
    const request = createPrnReasonLookupRequestFromText(internal, part);
    const definition = await resolvePrnReasonDefinitionAsyncForRequest(internal, request, options);
    reasons.push({
      text: part,
      i18n: definition?.i18n,
      coding: codingFromPrnDefinition(definition)
    });
  }
  internal.asNeededReasons = reasons;
}

function uniquePrnReasonRequests(
  requests: PrnReasonLookupRequest[] | undefined
): PrnReasonLookupRequest[] {
  const result: PrnReasonLookupRequest[] = [];
  const seen = new Set<string>();
  for (const request of requests ?? []) {
    const key = `${request.range?.start ?? ""}:${request.range?.end ?? ""}:${request.text}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(request);
  }
  return result;
}

function codingFromPrnDefinition(
  definition: (PrnReasonDefinition & { reasonTextOnly?: boolean }) | undefined
): (FhirCoding & { i18n?: Record<string, string> }) | undefined {
  const coding = definition?.coding;
  return coding?.code
    ? {
      code: coding.code,
      display: coding.display,
      system: coding.system ?? SNOMED_SYSTEM,
      extension: cloneExtensions(coding.extension),
      _display: clonePrimitiveElement(coding._display),
      i18n: coding.i18n ?? (definition?.reasonTextOnly || codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM &&
        hasSnomedFindingSitePostcoordination(coding.code) ? undefined : definition?.i18n)
    }
    : undefined;
}

function joinPrnReasonTexts(reasons: Array<{ text?: string }>): string | undefined {
  const texts = reasons
    .map((reason) => reason.text?.trim())
    .filter((text): text is string => Boolean(text));
  switch (texts.length) {
    case 0:
      return undefined;
    case 1:
      return texts[0];
    case 2:
      return `${texts[0]} or ${texts[1]}`;
    default:
      return `${texts.slice(0, -1).join(", ")} or ${texts[texts.length - 1]}`;
  }
}

function collectSuggestionsForRequestSync(
  internal: ParserState,
  request: PrnReasonLookupRequest,
  resolution: PrnReasonDefinition | undefined,
  options?: ParseOptions
): void {
  if (!request.isProbe && resolution) {
    return;
  }
  const suggestionMap = new Map<string, PrnReasonSuggestion>();
  if (resolution) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(resolution));
  }
  for (const definition of collectDefaultPrnReasonDefinitions(request)) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(definition));
  }
  for (const resolver of toArray(options?.prnReasonSuggestionResolvers)) {
    const result = resolver(request);
    if (isPromise(result)) {
      throw new Error(
        "PRN reason suggestion resolver returned a Promise; use parseSigAsync for asynchronous PRN reason suggestions."
      );
    }
    collectReasonSuggestionResult(suggestionMap, result);
  }
  const suggestions = Array.from(suggestionMap.values());
  if (suggestions.length || request.isProbe) {
    internal.prnReasonLookups.push({ request, suggestions });
  }
}

async function collectSuggestionsForRequestAsync(
  internal: ParserState,
  request: PrnReasonLookupRequest,
  resolution: PrnReasonDefinition | undefined,
  options?: ParseOptions
): Promise<void> {
  if (!request.isProbe && resolution) {
    return;
  }
  const suggestionMap = new Map<string, PrnReasonSuggestion>();
  if (resolution) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(resolution));
  }
  for (const definition of collectDefaultPrnReasonDefinitions(request)) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(definition));
  }
  for (const resolver of toArray(options?.prnReasonSuggestionResolvers)) {
    const result = await resolver(request);
    collectReasonSuggestionResult(suggestionMap, result);
  }
  const suggestions = Array.from(suggestionMap.values());
  if (suggestions.length || request.isProbe) {
    internal.prnReasonLookups.push({ request, suggestions });
  }
}

function normalizeReasonIdentity(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function matchingExistingReason(
  reasons: CanonicalPrnReasonExpr[],
  request: PrnReasonLookupRequest
): CanonicalPrnReasonExpr | undefined {
  const identities = [request.text, request.originalText, request.canonical]
    .map(normalizeReasonIdentity)
    .filter(Boolean);
  return reasons.find((reason) => {
    const identity = normalizeReasonIdentity(reason.text);
    return Boolean(identity && identities.indexOf(identity) >= 0);
  });
}

function runMultiplePrnReasonResolutionSync(
  internal: ParserState,
  requests: PrnReasonLookupRequest[],
  options?: ParseOptions
): void {
  internal.prnReasonLookups = [];
  internal.asNeeded = true;
  const existingReasons = internal.asNeededReasons?.slice() ?? [];
  const primaryTrigger = internal.asNeededReasonTriggerPhase;
  const reasons = [];
  for (const request of requests) {
    const definition = resolvePrnReasonDefinitionSyncForRequest(internal, request, options);
    const existingReason = matchingExistingReason(existingReasons, request);
    reasons.push({
      text: request.text,
      i18n: definition?.i18n,
      spatialRelation: request.locativeSiteSpatialRelation ?? parseBodySiteSpatialRelationExtension(definition?.coding),
      triggerPhase: existingReason?.triggerPhase ?? primaryTrigger,
      coding: codingFromPrnDefinition(definition)
    });
    collectSuggestionsForRequestSync(internal, request, definition, options);
  }
  internal.asNeededReasons = reasons;
  internal.asNeededReason = joinPrnReasonTexts(reasons);
  internal.asNeededReasonTriggerPhase = reasons[0]?.triggerPhase;
  if (reasons.length === 1) {
    internal.asNeededReasonCoding = reasons[0]?.coding;
    if (internal.primaryClause.prn?.reason)
      internal.primaryClause.prn.reason.spatialRelation = reasons[0]?.spatialRelation;
  } else {
    internal.asNeededReasonCoding = undefined;
  }
}

async function runMultiplePrnReasonResolutionAsync(
  internal: ParserState,
  requests: PrnReasonLookupRequest[],
  options?: ParseOptions
): Promise<void> {
  internal.prnReasonLookups = [];
  internal.asNeeded = true;
  const existingReasons = internal.asNeededReasons?.slice() ?? [];
  const primaryTrigger = internal.asNeededReasonTriggerPhase;
  const reasons = [];
  for (const request of requests) {
    const definition = await resolvePrnReasonDefinitionAsyncForRequest(internal, request, options);
    const existingReason = matchingExistingReason(existingReasons, request);
    reasons.push({
      text: request.text,
      i18n: definition?.i18n,
      spatialRelation: request.locativeSiteSpatialRelation ?? parseBodySiteSpatialRelationExtension(definition?.coding),
      triggerPhase: existingReason?.triggerPhase ?? primaryTrigger,
      coding: codingFromPrnDefinition(definition)
    });
    await collectSuggestionsForRequestAsync(internal, request, definition, options);
  }
  internal.asNeededReasons = reasons;
  internal.asNeededReason = joinPrnReasonTexts(reasons);
  internal.asNeededReasonTriggerPhase = reasons[0]?.triggerPhase;
  if (reasons.length === 1) {
    internal.asNeededReasonCoding = reasons[0]?.coding;
    if (internal.primaryClause.prn?.reason)
      internal.primaryClause.prn.reason.spatialRelation = reasons[0]?.spatialRelation;
  } else {
    internal.asNeededReasonCoding = undefined;
  }
}

function definitionToPrnSuggestion(
  definition: PrnReasonDefinition
): PrnReasonSuggestion {
  return {
    coding: definition.coding?.code
      ? {
        code: definition.coding.code,
        display: definition.coding.display,
        system: definition.coding.system ?? SNOMED_SYSTEM,
        extension: cloneExtensions(definition.coding.extension)
      }
      : undefined,
    text: definition.text ?? definition.coding?.display
  };
}

function addReasonSuggestionToMap(
  map: Map<string, PrnReasonSuggestion>,
  suggestion: PrnReasonSuggestion | undefined
) {
  if (!suggestion) {
    return;
  }
  const coding = suggestion.coding;
  const key = coding?.code
    ? `${coding.system ?? SNOMED_SYSTEM}|${coding.code}|${normalizePrnReasonKey(suggestion.text ?? coding.display ?? "")}`
    : suggestion.text
      ? `text:${suggestion.text.toLowerCase()}`
      : undefined;
  if (!key || map.has(key)) {
    return;
  }
  map.set(key, suggestion);
}

function collectReasonSuggestionResult(
  map: Map<string, PrnReasonSuggestion>,
  result:
    | PrnReasonSuggestionsResult
    | PrnReasonSuggestion[]
    | PrnReasonSuggestion
    | null
    | undefined
) {
  if (!result) {
    return;
  }
  const suggestions = Array.isArray(result)
    ? result
    : typeof result === "object" && "suggestions" in result
      ? (result as PrnReasonSuggestionsResult).suggestions
      : [result];
  for (const suggestion of suggestions) {
    addReasonSuggestionToMap(map, suggestion);
  }
}

function collectDefaultPrnReasonDefinitions(
  request: PrnReasonLookupRequest
): PrnReasonDefinition[] {
  const canonicals = collectPrnReasonLookupCanonicals(request);
  const normalized = request.normalized;
  const seen = new Set<PrnReasonDefinition>();
  for (const entry of DEFAULT_PRN_REASON_ENTRIES) {
    if (!entry.canonical) {
      continue;
    }
    if (
      arrayIncludes(canonicals, entry.canonical) ||
      canonicals.some((canonical) =>
        entry.canonical.includes(canonical) || canonical.includes(entry.canonical)
      )
    ) {
      seen.add(entry.definition);
      continue;
    }
    for (const term of entry.terms) {
      const normalizedTerm = normalizePrnReasonKey(term);
      if (!normalizedTerm) {
        continue;
      }
      if (canonicals.some((canonical) => canonical.includes(normalizedTerm))) {
        seen.add(entry.definition);
        break;
      }
      if (normalized.includes(normalizedTerm)) {
        seen.add(entry.definition);
        break;
      }
    }
  }
  if (!seen.size) {
    for (const entry of DEFAULT_PRN_REASON_ENTRIES) {
      seen.add(entry.definition);
    }
  }
  return Array.from(seen);
}

function runPrnReasonResolutionSync(
  internal: ParserState,
  options?: ParseOptions
): void {
  const requests = uniquePrnReasonRequests(internal.prnReasonLookupRequests);
  if (requests.length) {
    runMultiplePrnReasonResolutionSync(internal, requests, options);
    return;
  }

  internal.prnReasonLookups = [];
  const request = internal.prnReasonLookupRequest;
  if (!request) {
    return;
  }

  const canonicals = collectPrnReasonLookupCanonicals(request);
  const combinedCanonical = buildCombinedPrnReasonCanonical(request);
  const selection = matchPrnReasonSelection(options?.prnReasonSelections, request)?.resolution;
  const exactCustomDefinition =
    lookupConfiguredPrnReasonDefinition(options, request.canonical) ??
    lookupConfiguredPrnReasonDefinition(options, combinedCanonical ?? "");
  const customDefinition = lookupConfiguredPrnReasonDefinition(options, canonicals);
  const inferredDefinition = inferSiteSpecificPrnReasonDefinition(internal, request, options);
  let resolution = selection ?? customDefinition;
  let definitionOrigin: "stock" | "caller" = resolution ? "caller" : "stock";

  if (!resolution) {
    for (const resolver of toArray(options?.prnReasonResolvers)) {
      const result = resolver(request);
      if (isPromise(result)) {
        throw new Error(
          "PRN reason resolver returned a Promise; use parseSigAsync for asynchronous PRN reason resolution."
        );
      }
      if (result) {
        resolution = result;
        definitionOrigin = "caller";
        break;
      }
    }
  }

  const exactDefaultDefinition =
    lookupDefaultPrnReasonDefinition(request.canonical) ??
    lookupDefaultPrnReasonDefinition(combinedCanonical ?? "");
  const hasExactCombinedDefinition = Boolean(exactCustomDefinition || exactDefaultDefinition);
  const defaultDefinition = buildPostcoordinatedPrnReasonDefinition(
    request,
    lookupDefaultPrnReasonDefinition(canonicals),
    hasExactCombinedDefinition
  );
  if (!resolution && inferredDefinition) {
    resolution = inferredDefinition;
  }
  if (!resolution && defaultDefinition) {
    resolution = defaultDefinition;
  }
  resolution = buildPostcoordinatedPrnReasonDefinition(
    request,
    resolution,
    hasExactCombinedDefinition,
    definitionOrigin
  );

  if (resolution) {
    applyPrnReasonDefinition(internal, resolution);
    if (request.locativeSiteSpatialRelation && internal.primaryClause.prn?.reason) {
      internal.primaryClause.prn.reason.spatialRelation = request.locativeSiteSpatialRelation;
    }
  } else {
    internal.asNeededReasonCoding = undefined;
  }
  maybeApplyCoordinatedPrnReasonsSync(internal, options);

  const needsSuggestions = request.isProbe || !resolution;
  if (!needsSuggestions) {
    return;
  }

  const suggestionMap = new Map<string, PrnReasonSuggestion>();
  if (selection) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(selection));
  }
  if (customDefinition) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(customDefinition));
  }
  if (inferredDefinition) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(inferredDefinition));
  }
  if (defaultDefinition) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(defaultDefinition));
  }
  for (const definition of collectDefaultPrnReasonDefinitions(request)) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(definition));
  }

  for (const resolver of toArray(options?.prnReasonSuggestionResolvers)) {
    const result = resolver(request);
    if (isPromise(result)) {
      throw new Error(
        "PRN reason suggestion resolver returned a Promise; use parseSigAsync for asynchronous PRN reason suggestions."
      );
    }
    collectReasonSuggestionResult(suggestionMap, result);
  }

  const suggestions = Array.from(suggestionMap.values());
  if (suggestions.length || request.isProbe) {
    internal.prnReasonLookups.push({ request, suggestions });
  }
}

async function runPrnReasonResolutionAsync(
  internal: ParserState,
  options?: ParseOptions
): Promise<void> {
  const requests = uniquePrnReasonRequests(internal.prnReasonLookupRequests);
  if (requests.length) {
    await runMultiplePrnReasonResolutionAsync(internal, requests, options);
    return;
  }

  internal.prnReasonLookups = [];
  const request = internal.prnReasonLookupRequest;
  if (!request) {
    return;
  }

  const canonicals = collectPrnReasonLookupCanonicals(request);
  const combinedCanonical = buildCombinedPrnReasonCanonical(request);
  const selection = matchPrnReasonSelection(options?.prnReasonSelections, request)?.resolution;
  const exactCustomDefinition =
    lookupConfiguredPrnReasonDefinition(options, request.canonical) ??
    lookupConfiguredPrnReasonDefinition(options, combinedCanonical ?? "");
  const customDefinition = lookupConfiguredPrnReasonDefinition(options, canonicals);
  const inferredDefinition = inferSiteSpecificPrnReasonDefinition(internal, request, options);
  let resolution = selection ?? customDefinition;
  let definitionOrigin: "stock" | "caller" = resolution ? "caller" : "stock";

  if (!resolution) {
    for (const resolver of toArray(options?.prnReasonResolvers)) {
      const result = await resolver(request);
      if (result) {
        resolution = result;
        definitionOrigin = "caller";
        break;
      }
    }
  }

  const exactDefaultDefinition =
    lookupDefaultPrnReasonDefinition(request.canonical) ??
    lookupDefaultPrnReasonDefinition(combinedCanonical ?? "");
  const hasExactCombinedDefinition = Boolean(exactCustomDefinition || exactDefaultDefinition);
  const defaultDefinition = buildPostcoordinatedPrnReasonDefinition(
    request,
    lookupDefaultPrnReasonDefinition(canonicals),
    hasExactCombinedDefinition
  );
  if (!resolution && inferredDefinition) {
    resolution = inferredDefinition;
  }
  if (!resolution && defaultDefinition) {
    resolution = defaultDefinition;
  }
  resolution = buildPostcoordinatedPrnReasonDefinition(
    request,
    resolution,
    hasExactCombinedDefinition,
    definitionOrigin
  );

  if (resolution) {
    applyPrnReasonDefinition(internal, resolution);
    if (request.locativeSiteSpatialRelation && internal.primaryClause.prn?.reason) {
      internal.primaryClause.prn.reason.spatialRelation = request.locativeSiteSpatialRelation;
    }
  } else {
    internal.asNeededReasonCoding = undefined;
  }
  await maybeApplyCoordinatedPrnReasonsAsync(internal, options);

  const needsSuggestions = request.isProbe || !resolution;
  if (!needsSuggestions) {
    return;
  }

  const suggestionMap = new Map<string, PrnReasonSuggestion>();
  if (selection) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(selection));
  }
  if (customDefinition) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(customDefinition));
  }
  if (inferredDefinition) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(inferredDefinition));
  }
  if (defaultDefinition) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(defaultDefinition));
  }
  for (const definition of collectDefaultPrnReasonDefinitions(request)) {
    addReasonSuggestionToMap(suggestionMap, definitionToPrnSuggestion(definition));
  }

  for (const resolver of toArray(options?.prnReasonSuggestionResolvers)) {
    const result = await resolver(request);
    collectReasonSuggestionResult(suggestionMap, result);
  }

  const suggestions = Array.from(suggestionMap.values());
  if (suggestions.length || request.isProbe) {
    internal.prnReasonLookups.push({ request, suggestions });
  }
}

function toArray<T>(value: T | T[] | undefined): T[] {
  if (!value) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function isPromise<T>(value: unknown): value is Promise<T> {
  return !!value && typeof (value as { then?: unknown }).then === "function";
}
