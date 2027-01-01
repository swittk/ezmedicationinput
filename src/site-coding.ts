import { DEFAULT_BODY_SITE_SNOMED, normalizeBodySiteKey, splitBodySiteLaterality } from "./maps";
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
import { baseLanguageTag, localizedValue } from "./localization";
import { inferMedicationLocale } from "./locale-detection";
import { getInstructionActionLocaleAdapter, selectedSiteModifierText, siteTranslationWording } from "./instruction-action-locale-adapter";
import { lexInput } from "./lexer/lex";
import { composeBodySiteNominalModifiers, resolveBodySitePhrase } from "./body-site-grammar";
import { bodySiteTextWithInheritedLaterality } from "./body-site-target";
import { getBodySiteText } from "./body-site-lookup";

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

  const suppliedI18n = resolution?.i18n;
  const defaultDefinition = canonical ? DEFAULT_BODY_SITE_SNOMED[canonical] : undefined;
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
    if (suppliedI18n) internal.siteSource = selection || customDefinition ? "selection" : "resolver";
  } else {
    internal.siteCoding = undefined;
  }

  const needsSuggestions = request.isProbe || !resolution;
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

  const suppliedI18n = resolution?.i18n;
  const defaultDefinition = canonical ? DEFAULT_BODY_SITE_SNOMED[canonical] : undefined;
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
    if (suppliedI18n) internal.siteSource = selection || customDefinition ? "selection" : "resolver";
  } else {
    internal.siteCoding = undefined;
  }

  const needsSuggestions = request.isProbe || !resolution;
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
  if (!map) {
    return undefined;
  }
  const direct = map[canonical];
  if (direct) {
    return direct;
  }
  for (const [key, definition] of objectEntries(map)) {
    if (normalizeBodySiteKey(key) === canonical) {
      return definition;
    }
    if (definition.aliases) {
      for (const alias of definition.aliases) {
        if (normalizeBodySiteKey(alias) === canonical) {
          return definition;
        }
      }
    }
  }
  return undefined;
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

function applySiteDefinition(
  internal: ParserState, definition: BodySiteDefinition, suppliedI18n: BodySiteDefinition["i18n"]
): void {
  const priorSiteText = internal.siteText;
  const coding = definition.coding;
  const selectedI18n = mergeI18nRecords(definition.i18n, coding?.i18n);
  // Keep whole-site translations off a broader Coding display when the
  // authored request carries laterality or modifiers absent from the coding.
  const requestLaterality = internal.siteLookupRequest?.canonical
    ? splitBodySiteLaterality(internal.siteLookupRequest.canonical) : undefined;
  const codingHasLaterality = Boolean(coding?.display && splitBodySiteLaterality(coding.display));
  const requestModifiers = internal.siteLookupRequest?.nominalModifiers;
  const codingWords = requestModifiers?.length && coding?.display
    ? new Set(lexInput(coding.display).map(token => token.canonical ?? token.lower)) : undefined;
  const missingCodingModifiers = Boolean(requestModifiers?.length &&
    (!codingWords || !requestModifiers.every(modifier => codingWords.has(modifier))));
  const broaderCoding = Boolean(
    (suppliedI18n && definition.i18n && suppliedI18n === definition.i18n) &&
    (requestLaterality && !codingHasLaterality || missingCodingModifiers)
  );
  internal.siteCoding = coding?.code
    ? {
        code: coding.code,
        display: coding.display,
        system: coding.system ?? SNOMED_SYSTEM,
        i18n: broaderCoding ? coding.i18n : selectedI18n
      }
    : undefined;
  // A local identifier is retained on export. Only its registered nominal
  // can establish compatibility with the side on the original anatomy.
  const local = coding?.system && coding.system !== SNOMED_SYSTEM;
  const selectedText = bodySiteTextWithInheritedLaterality(
    definition.text, local ? undefined : coding, internal.siteLookupRequest?.canonical);
  const modifiers = internal.siteLookupRequest?.nominalModifiers;
  const selectedWords = modifiers?.length && selectedText
    ? new Set(lexInput(selectedText).map(token => token.canonical ?? token.lower)) : undefined;
  if (modifiers?.length && internal.siteLookupRequest?.text &&
      !modifiers.every(modifier => selectedWords?.has(modifier))) {
    const remainingModifiers = modifiers.filter(modifier => !selectedWords?.has(modifier));
    // Without the optional wording capability, retain both the selected anatomy
    // and its already recognized modifiers as authored words.
    const authored = internal.siteLookupRequest.text;
    // Anatomy named only through its translations still has one English nominal
    // for a focus that was written in another language.
    const focusHead = selectedText ??
      (inferMedicationLocale(authored) !== "en" ? localizedValue(definition.i18n, "en") : undefined);
    const focusedText = focusHead && composeBodySiteNominalModifiers(focusHead, remainingModifiers);
    if (focusedText) internal.siteText = resolveBodySitePhrase(focusedText)?.displayText ?? focusedText;
    else if (!selectedText || normalizeBodySiteKey(selectedText) === internal.siteLookupRequest.canonical)
      internal.siteText = authored;
    else {
      const sourceWords = lexInput(authored);
      const suffix = remainingModifiers.map(modifier =>
        sourceWords.find(word => (word.canonical ?? word.lower) === modifier)?.original ?? modifier);
      internal.siteText = [selectedText, ...suffix].join(" ");
    }
  } else if (selectedText) {
    internal.siteText = selectedText;
  } else if (internal.siteLookupRequest?.text) {
    // A coding-only definition keeps the grammar's expansion of an elided side.
    internal.siteText = priorSiteText &&
      normalizeBodySiteKey(priorSiteText) === internal.siteLookupRequest.canonical
      ? priorSiteText : internal.siteLookupRequest.text;
  }
  // A selected anatomy replaces the source-derived wording for that nominal.
  // Its authored modifiers and spatial relation remain with their own owners.
  if (selectedI18n ||
      normalizeBodySiteKey(internal.siteText ?? "") !== normalizeBodySiteKey(priorSiteText ?? "")) {
    // Whole provider wording belongs to the selected Site. A Coding display
    // remains its own annotation and cannot become the complete nominal.
    // Only the supplied label's registered wording provider may realize its
    // inherited side. A missing capability retains the complete label.
    // A local identifier stays on the Site. Its selected nominal supplies
    // the anatomical head for a registered whole-label translation.
    const selectedSite = suppliedI18n && selectedText
      ? resolveBodySitePhrase(selectedText) : undefined;
    const selectedHead = selectedSite?.resolutionCanonical ??
      (suppliedI18n && !selectedText && !local && coding?.code ? getBodySiteText(coding) : undefined);
    const translationHead = local && selectedText || selectedHead && splitBodySiteLaterality(selectedHead)
      ? selectedHead : internal.siteLookupRequest?.canonical;
    const wholeI18n = suppliedI18n
      ? objectFromEntries(objectEntries(suppliedI18n).map(([locale, text]) => {
        const adapter = getInstructionActionLocaleAdapter(locale);
        const registered = adapter.locale === (baseLanguageTag(locale) ?? locale.toLowerCase());
        const wording = registered && siteTranslationWording(adapter);
        let wholeText = wording
          ? bodySiteTextWithInheritedLaterality(
            text, local ? undefined : coding, translationHead, wording) ?? text
          : text;
        if (registered && modifiers?.length) {
          const selected = resolveBodySitePhrase(wholeText, undefined, { allowTerminalModifierInheritance: true });
          // With no selected scalar, a coding for the same broader head
          // carries the source side into this whole-label comparison.
          const head = internal.siteLookupRequest?.canonical;
          const inherited = !selectedText && head && splitBodySiteLaterality(head);
          const sided = inherited && head && coding?.code && (coding.system ?? SNOMED_SYSTEM) === SNOMED_SYSTEM &&
            DEFAULT_BODY_SITE_SNOMED[inherited.baseText]?.coding?.code === coding.code
            ? DEFAULT_BODY_SITE_SNOMED[head]?.coding : undefined;
          // A local identifier does not replace the typed anatomy of a
          // selection without a scalar label. Match its wording to that head.
          const anatomy = head ? DEFAULT_BODY_SITE_SNOMED[head]?.coding : undefined;
          const sourceCoding = selectedSite?.coding ||
            sided || (!selectedText && coding?.system && coding.system !== SNOMED_SYSTEM && anatomy) ||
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
    internal.siteI18n = wholeI18n ?? (internal.siteCoding ? undefined : selectedI18n);
  }
  if (definition.administrationTargetCount !== undefined) {
    internal.siteAdministrationTargetCount = definition.administrationTargetCount;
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
