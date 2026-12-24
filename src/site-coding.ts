import { DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey, splitBodySiteLaterality } from "./maps";
import { getBodySiteText } from "./body-site-lookup";
import { ParserState } from "./parser-state";
import { mergeI18nRecords } from "./fhir-translations";
import {
  BodySiteDefinition,
  ParseOptions,
  SiteCodeLookupRequest,
  SiteCodeSelection,
  SiteCodeSuggestion,
  SiteCodeSuggestionsResult
} from "./types";
import { objectEntries, objectFromEntries } from "./utils/object";
import { baseLanguageTag } from "./localization";
import { selectedSiteModifierText, selectedSiteWording } from "./instruction-action-locale-adapter";
import { getInstructionActionLocaleAdapter } from "./instruction-locale-providers";
import { lexInput } from "./lexer/lex";
import { composeBodySiteNominalModifiers, lookupBodySiteDefinition as lookupSiteDefinition, resolveBodySitePhrase } from "./body-site-grammar";
import { bodySiteTextWithInheritedLaterality, getBodySiteAdministrationTargetCount } from "./body-site-target";

const SNOMED_SYSTEM = "http://snomed.info/sct";

function toArray<T>(value: T | T[] | undefined): T[] {
  if (!value) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function isPromise<T>(value: unknown): value is Promise<T> {
  return !!value && typeof (value as { then?: unknown }).then === "function";
}

export function applySiteCoding(
  internal: ParserState,
  options?: ParseOptions
): void {
  runSiteCodingResolutionSync(internal, options);
}

export async function applySiteCodingAsync(
  internal: ParserState,
  options?: ParseOptions
): Promise<void> {
  await runSiteCodingResolutionAsync(internal, options);
}

function runSiteCodingResolutionSync(
  internal: ParserState,
  options?: ParseOptions
): void {
  internal.siteLookups = [];
  const request = internal.siteLookupRequest;
  if (!request) {
    return;
  }

  const canonical = request.canonical;
  const selection = pickSiteSelection(options?.siteCodeSelections, request);
  const customDefinition = lookupBodySiteDefinition(options?.siteCodeMap, canonical);
  let resolution = selection ?? customDefinition;

  if (!resolution) {
    for (const resolver of toArray(options?.siteCodeResolvers)) {
      const result = resolver(request);
      if (isPromise(result)) {
        throw new Error(
          "Site code resolver returned a Promise; use parseSigAsync for asynchronous site resolution."
        );
      }
      if (result) {
        resolution = result;
        break;
      }
    }
  }

  const defaultDefinition = canonical ? DEFAULT_BODY_SITE_SNOMED[canonical] : undefined;
  const resolved = applySelectedSiteResolution(internal, resolution, defaultDefinition,
    selection || customDefinition ? "selection" : "resolver");

  const needsSuggestions = request.isProbe || !resolved;
  if (!needsSuggestions) {
    return;
  }

  const suggestionMap = new Map<string, SiteCodeSuggestion>();
  if (selection) {
    addSuggestionToMap(
      suggestionMap,
      definitionToSuggestion(selection, selection === defaultDefinition)
    );
  }
  if (customDefinition) {
    addSuggestionToMap(suggestionMap, definitionToSuggestion(customDefinition));
  }
  if (defaultDefinition) {
    addSuggestionToMap(suggestionMap, definitionToSuggestion(defaultDefinition, true));
  }

  for (const resolver of toArray(options?.siteCodeSuggestionResolvers)) {
    const result = resolver(request);
    if (isPromise(result)) {
      throw new Error(
        "Site code suggestion resolver returned a Promise; use parseSigAsync for asynchronous site suggestions."
      );
    }
    collectSuggestionResult(suggestionMap, result);
  }

  const suggestions = Array.from(suggestionMap.values());
  if (suggestions.length || request.isProbe) {
    internal.siteLookups.push({ request, suggestions });
  }
}

async function runSiteCodingResolutionAsync(
  internal: ParserState,
  options?: ParseOptions
): Promise<void> {
  internal.siteLookups = [];
  const request = internal.siteLookupRequest;
  if (!request) {
    return;
  }

  const canonical = request.canonical;
  const selection = pickSiteSelection(options?.siteCodeSelections, request);
  const customDefinition = lookupBodySiteDefinition(options?.siteCodeMap, canonical);
  let resolution = selection ?? customDefinition;

  if (!resolution) {
    for (const resolver of toArray(options?.siteCodeResolvers)) {
      const result = await resolver(request);
      if (result) {
        resolution = result;
        break;
      }
    }
  }

  const defaultDefinition = canonical ? DEFAULT_BODY_SITE_SNOMED[canonical] : undefined;
  const resolved = applySelectedSiteResolution(internal, resolution, defaultDefinition,
    selection || customDefinition ? "selection" : "resolver");

  const needsSuggestions = request.isProbe || !resolved;
  if (!needsSuggestions) {
    return;
  }

  const suggestionMap = new Map<string, SiteCodeSuggestion>();
  if (selection) {
    addSuggestionToMap(
      suggestionMap,
      definitionToSuggestion(selection, selection === defaultDefinition)
    );
  }
  if (customDefinition) {
    addSuggestionToMap(suggestionMap, definitionToSuggestion(customDefinition));
  }
  if (defaultDefinition) {
    addSuggestionToMap(suggestionMap, definitionToSuggestion(defaultDefinition, true));
  }

  for (const resolver of toArray(options?.siteCodeSuggestionResolvers)) {
    const result = await resolver(request);
    collectSuggestionResult(suggestionMap, result);
  }

  const suggestions = Array.from(suggestionMap.values());
  if (suggestions.length || request.isProbe) {
    internal.siteLookups.push({ request, suggestions });
  }
}

export function lookupBodySiteDefinition(
  map: Record<string, BodySiteDefinition> | undefined,
  canonical: string
): BodySiteDefinition | undefined {
  return lookupSiteDefinition(map, canonical, true);
}

function pickSiteSelection(
  selections: SiteCodeSelection | SiteCodeSelection[] | undefined,
  request: SiteCodeLookupRequest
): BodySiteDefinition | undefined {
  if (!selections) {
    return undefined;
  }
  const canonical = request.canonical;
  const normalizedText = normalizeBodySiteKey(request.text);
  const requestRange = request.range;
  for (const selection of toArray(selections)) {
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
      if (normalizeBodySiteKey(selection.canonical) !== canonical) {
        continue;
      }
      matched = true;
    } else if (selection.text) {
      const normalizedSelection = normalizeBodySiteKey(selection.text);
      if (normalizedSelection !== canonical && normalizedSelection !== normalizedText) {
        continue;
      }
      matched = true;
    }
    if (!selection.range && !selection.canonical && !selection.text) {
      continue;
    }
    if (matched) {
      return selection.resolution;
    }
  }
  return undefined;
}

/** Stock lookup can supply a missing coding. It must not relabel a
 * qualified anatomical noun which the grammar has already selected from
 * that same terminology. An actual user resolution always owns its label. */
function applySelectedSiteResolution(
  internal: ParserState, resolution: BodySiteDefinition | undefined,
  defaultDefinition: BodySiteDefinition | undefined, source: "selection" | "resolver"
): boolean {
  const request = internal.siteLookupRequest!, canonical = request.canonical;
  const site = internal.selectedHpsgSign?.synsem.valence.site;
  if (!resolution && site?.nominalWording && site.lookupRequest === request &&
      site.coding?.code && site.coding.code === defaultDefinition?.coding?.code &&
      (site.coding.system ?? SNOMED_SYSTEM) === (defaultDefinition.coding.system ?? SNOMED_SYSTEM)) return true;
  const suppliedI18n = resolution !== defaultDefinition ? resolution?.i18n : undefined;
  if (!resolution && defaultDefinition) {
    // A typed ellipsis may already select the complete registered nominal while
    // the lookup retains its shorter authored source. Preserve that proven
    // wording only for stock fallback; explicit provider resolutions own theirs.
    resolution = internal.siteText && internal.siteText !== request.text &&
      normalizeBodySiteKey(internal.siteText) === canonical
      ? { ...defaultDefinition, text: internal.siteText } : defaultDefinition;
  }

  if (resolution) {
    applySiteDefinition(internal, resolution, suppliedI18n);
    if (suppliedI18n) internal.siteSource = source;
  } else {
    internal.siteCoding = undefined;
  }

  return !!resolution;
}

function applySiteDefinition(
  internal: ParserState, definition: BodySiteDefinition, suppliedI18n: BodySiteDefinition["i18n"]
): void {
  const priorSiteText = internal.siteText;
  const coding = definition.coding;
  const selectedI18n = mergeI18nRecords(definition.i18n, coding?.i18n);
  internal.siteCoding = coding?.code
    ? {
        code: coding.code,
        display: coding.display,
        system: coding.system ?? SNOMED_SYSTEM,
        i18n: selectedI18n
      }
    : undefined;
  // A local identifier stays on the Site. Its registered scalar label
  // can still name the same anatomy without the side selected by the SIG.
  const local = coding?.system && coding.system !== SNOMED_SYSTEM;
  const selectedText = bodySiteTextWithInheritedLaterality(
    definition.text, local ? undefined : coding, internal.siteLookupRequest?.canonical);
  const modifiers = internal.siteLookupRequest?.nominalModifiers;
  const selectedWords = modifiers?.length && selectedText
    ? new Set(lexInput(selectedText).map(token => token.canonical ?? token.lower)) : undefined;
  if (modifiers?.length && internal.siteLookupRequest?.text &&
      !modifiers.every(modifier => selectedWords?.has(modifier))) {
    const remainingModifiers = modifiers.filter(modifier => !selectedWords?.has(modifier));
    const focusedText = selectedText && composeBodySiteNominalModifiers(selectedText, remainingModifiers);
    // Without the optional wording capability, retain both the selected anatomy
    // and its already recognized modifiers as authored words.
    internal.siteText = focusedText
      ? resolveBodySitePhrase(focusedText)?.displayText ?? focusedText
      : selectedText ? [selectedText, ...remainingModifiers].join(" ") : internal.siteLookupRequest.text;
  } else if (selectedText) {
    internal.siteText = selectedText;
  } else if (internal.siteLookupRequest?.text) {
    internal.siteText = internal.siteLookupRequest.text;
  }
  // Preserve the whole nominal's wording only through this same selected Site
  // copy. A Coding translation alone does not cover independent authored text.
  const selectedSite = internal.selectedHpsgSign?.synsem.valence.site;
  const retainsSelectedSite = selectedSite?.lookupRequest !== undefined &&
    selectedSite.lookupRequest === internal.siteLookupRequest &&
    selectedSite.attachmentClass !== "procedure" &&
    selectedSite.text === internal.siteText &&
    selectedSite.coding?.code === internal.siteCoding?.code &&
    (selectedSite.coding?.system ?? SNOMED_SYSTEM) === (internal.siteCoding?.system ?? SNOMED_SYSTEM) &&
    objectEntries(selectedI18n ?? {}).every(([locale, text]) =>
      internal.siteI18n?.[locale] === text || selectedSite.coding?.i18n?.[locale] === text);
  if (internal.siteCoding || selectedI18n ||
      normalizeBodySiteKey(internal.siteText ?? "") !== normalizeBodySiteKey(priorSiteText ?? "")) {
    // Local identifiers stay on the Site. A registered translation inherits
    // a side only from the selected anatomical head of this same Site.
    const selectedNominal = suppliedI18n && selectedText ? resolveBodySitePhrase(selectedText) : undefined;
    const selectedHead = selectedNominal?.resolutionCanonical ??
      (suppliedI18n && !selectedText && !local && coding?.code ? getBodySiteText(coding) : undefined);
    const translationHead = local && selectedText || selectedHead && splitBodySiteLaterality(selectedHead)
      ? selectedHead : internal.siteLookupRequest?.canonical;
    const wholeI18n = suppliedI18n
      ? objectFromEntries(objectEntries(suppliedI18n).map(([locale, text]) => {
        const adapter = getInstructionActionLocaleAdapter(locale);
        const registered = adapter.locale === (baseLanguageTag(locale) ?? locale.toLowerCase());
        const wording = registered ? selectedSiteWording(adapter) : undefined;
        let wholeText = wording?.bodySiteLaterality
          ? bodySiteTextWithInheritedLaterality(
            text, local ? undefined : coding, translationHead, wording) ?? text
          : text;
        if (registered && modifiers?.length && adapter.bodySiteNominalModifiers) {
          const selected = resolveBodySitePhrase(wholeText, undefined, { allowTerminalModifierInheritance: true });
          // A clinic identifier without a scalar label does not replace the
          // selected anatomical head when comparing whole-site translations.
          const head = internal.siteLookupRequest?.canonical;
          const anatomy = head ? DEFAULT_BODY_SITE_SNOMED[head]?.coding : undefined;
          const sourceCoding = selectedNominal?.coding ||
            (!selectedText && coding?.system && coding.system !== SNOMED_SYSTEM && anatomy) ||
            coding || anatomy;
          // Only a recognized label for the same anatomy omits these source-owned
          // modifiers. Complete or opaque provider wording retains its authority.
          if (selected?.coding?.code && sourceCoding?.code === selected.coding.code &&
              (sourceCoding.system ?? SNOMED_SYSTEM) === (selected.coding.system ?? SNOMED_SYSTEM)) {
            const remaining = modifiers.filter(modifier => (selected.nominalModifiers?.indexOf(modifier) ?? -1) < 0);
            if (remaining.length) wholeText = selectedSiteModifierText(adapter, wholeText, remaining) ?? wholeText;
          }
        }
        return [locale, wholeText];
      })) : suppliedI18n;
    // This lookup was issued by the actual head, not by its longer
    // composed locative. A definition for that head can label its Coding
    // but cannot translate away the separately selected landmark.
    const headOnly = internal.siteLookupRequest?.headOfSpatialSite && !definition.spatialRelation;
    internal.siteI18n = headOnly ? undefined : wholeI18n ?? (internal.siteCoding
      ? retainsSelectedSite ? internal.siteI18n : undefined
      : selectedI18n);
  }
  if (definition.administrationTargetCount !== undefined) {
    internal.siteAdministrationTargetCount = definition.administrationTargetCount;
  } else if (internal.siteAdministrationTargetCount === undefined) {
    // Bind an omitted count from the selected provider definition once. Native
    // compilation and emission consume this fact alongside the selected site;
    // an explicit source or provider count remains authoritative.
    internal.siteAdministrationTargetCount = getBodySiteAdministrationTargetCount({
      text: internal.siteText, coding: internal.siteCoding?.code ? { ...internal.siteCoding, code: internal.siteCoding.code } : undefined
    });
  }
  if (definition.spatialRelation) {
    internal.siteSpatialRelation = definition.spatialRelation;
  } else if (internal.siteLookupRequest?.spatialRelation) {
    internal.siteSpatialRelation = internal.siteLookupRequest.spatialRelation;
  }
}

function definitionToSuggestion(
  definition: BodySiteDefinition,
  omitRedundantText = false
): SiteCodeSuggestion | undefined {
  const coding = definition.coding;
  if (!coding?.code) {
    return undefined;
  }
  const text =
    omitRedundantText &&
    definition.text &&
    definition.text.trim().toLowerCase() !== coding.display?.trim().toLowerCase()
      ? definition.text
      : omitRedundantText
        ? undefined
        : definition.text;
  return {
    coding: {
      code: coding.code,
      display: coding.display,
      system: coding.system ?? SNOMED_SYSTEM
    },
    text
  };
}

function addSuggestionToMap(
  map: Map<string, SiteCodeSuggestion>,
  suggestion: SiteCodeSuggestion | undefined
): void {
  if (!suggestion) {
    return;
  }
  const coding = suggestion.coding;
  if (!coding?.code) {
    return;
  }
  const key = `${coding.system ?? SNOMED_SYSTEM}|${coding.code}`;
  if (!map.has(key)) {
    map.set(key, {
      coding: {
        code: coding.code,
        display: coding.display,
        system: coding.system ?? SNOMED_SYSTEM
      },
      text: suggestion.text
    });
  }
}

function collectSuggestionResult(
  map: Map<string, SiteCodeSuggestion>,
  result:
    | SiteCodeSuggestionsResult
    | SiteCodeSuggestion[]
    | SiteCodeSuggestion
    | null
    | undefined
): void {
  if (!result) {
    return;
  }
  const suggestions = Array.isArray(result)
    ? result
    : typeof result === "object" && "suggestions" in result
      ? (result as SiteCodeSuggestionsResult).suggestions
      : [result];
  for (const suggestion of suggestions) {
    addSuggestionToMap(map, suggestion);
  }
}
