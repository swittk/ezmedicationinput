import lexicalVocabulary from "./hpsg/lexical-classes.json";
import unitTerminologySource from "./unit-terminology.json";
import {
  BodySiteDefinition,
  EventTiming,
  FhirDayOfWeek,
  type FhirCoding,
  type FhirR6Coding,
  type FhirR6Quantity,
  type DoseUnitTerminologyEntry,
  FhirPeriodUnit,
  PrnReasonDefinition,
  RouteCode,
  SNOMEDCTRouteCodes
} from "./types";
import {
  SNOMED_CT_BILATERAL_QUALIFIER_CODE,
  SNOMED_CT_BILATERAL_QUALIFIER_DISPLAY,
  SNOMED_CT_LEFT_QUALIFIER_CODE,
  SNOMED_CT_LEFT_QUALIFIER_DISPLAY,
  SNOMED_CT_RIGHT_QUALIFIER_CODE,
  SNOMED_CT_RIGHT_QUALIFIER_DISPLAY,
  SNOMED_SYSTEM,
  codingSystemWithSnomedDefault
} from "./snomed";
import { buildSnomedBodySiteLateralityPostcoordinationCode } from "./snomed-postcoordination";
import {
  DEFAULT_SYMPTOM_DEFINITIONS,
  DEFAULT_SYMPTOM_ENTRIES,
  findSymptomDefinitionByCoding,
  normalizeSymptomKey,
  type SymptomDictionaryEntry
} from "./symptom-terminology";
import { objectEntries, objectFromEntries } from "./utils/object";
import { isLoosePhraseSeparatorChar, normalizeLoosePhraseKey } from "./utils/text";
import { shouldJoinAdjacentSourceTokens } from "./locale-detection";
import { firstTranslationContent, getPrimitiveTranslation } from "./fhir-translations";
import { localizedValue } from "./localization";
import type { FhirPrimitiveElement, FhirR6PrimitiveElement } from "./types";

type RouteSnomedEntry = [
  RouteCode,
  { code: SNOMEDCTRouteCodes; display: string }
];

const ROUTE_SNOMED_ENTRIES: RouteSnomedEntry[] = objectEntries(
  SNOMEDCTRouteCodes
).map(([display, code]) => {
  const routeCode = code as RouteCode;
  return [
    routeCode,
    { code: code as SNOMEDCTRouteCodes, display }
  ];
});

/**
 * SNOMED CT codings aligned with every known RouteCode. Keeping the structure
 * data-driven ensures any additions to the enumeration are surfaced
 * automatically throughout the library.
 */
export const ROUTE_SNOMED = objectFromEntries(
  ROUTE_SNOMED_ENTRIES
) as Record<RouteCode, { code: SNOMEDCTRouteCodes; display: string }>;

const REGISTERED_ROUTE_TEXT: Readonly<Record<string, string>> = lexicalVocabulary.routeLexicon.text;
export const ROUTE_TEXT = objectFromEntries(ROUTE_SNOMED_ENTRIES.map(([code, meta]) =>
  [code, REGISTERED_ROUTE_TEXT[code] ?? meta.display] as const)) as Record<RouteCode, string>;

export const ROUTE_BY_SNOMED = objectFromEntries(
  ROUTE_SNOMED_ENTRIES.map(([routeCode, meta]) => [meta.code, routeCode])
) as Record<SNOMEDCTRouteCodes, RouteCode>;

const IV_REFINEMENT_ROUTES = new Set<RouteCode>([
  RouteCode["Intravenous central route (qualifier value)"],
  RouteCode["Intravenous peripheral route (qualifier value)"]
]);

/** Prefer the first explicitly identified route; keep a systemless legacy fallback. */
export function routeCodeFromCodings(codings: readonly Pick<FhirCoding | FhirR6Coding, "system" | "_system" | "code">[] | undefined): RouteCode | undefined {
  let selected: RouteCode | undefined;
  let fallback: RouteCode | undefined;
  for (const coding of codings ?? []) {
    if (!coding.code || codingSystemWithSnomedDefault(coding) !== SNOMED_SYSTEM) continue;
    const route = ROUTE_BY_SNOMED[coding.code as SNOMEDCTRouteCodes];
    if (!route) continue;
    if (coding.system === SNOMED_SYSTEM) {
      if (coding.code !== "47625008") {
        if (!selected || IV_REFINEMENT_ROUTES.has(route)) return route;
        continue;
      }
      selected ??= route;
      continue;
    }
    fallback ??= route;
  }
  return selected ?? fallback;
}


function routeCodingTranslation(coding: FhirCoding | FhirR6Coding | undefined, locale: string): string | undefined {
  return getPrimitiveTranslation(coding?._display, locale) ?? localizedValue(coding?.i18n, locale);
}

/** Select the same supplied Coding label for realization and translation audit. */
export function routeCodingForDisplay(
  codings: readonly (FhirCoding | FhirR6Coding)[] | undefined, locale?: string, route?: RouteCode
): FhirCoding | FhirR6Coding | undefined {
  // A Coding naming another route, even a broader one, cannot label this one.
  if (route && codings && codings.length > 1) codings = codings.filter(coding => {
    const coded = coding.code && codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM
      ? ROUTE_BY_SNOMED[coding.code as SNOMEDCTRouteCodes] : undefined;
    return !coded || coded === route;
  });
  if (locale !== undefined) for (const coding of codings ?? []) {
    if (routeCodingTranslation(coding, locale) !== undefined) return coding;
  }
  return codings?.find(item => item.display) ?? codings?.find(item => item._display);
}

/** A short event or route label must stand on its own, not just occur
 * inside another word. Respect the locale's joined spelling as well. */
export function wordingIncludesLabel(phrase: string, label: string): boolean {
  const text = phrase.toLowerCase(), key = label.trim().toLowerCase();
  if (!key) return false;
  for (let i = text.indexOf(key); i >= 0; i = text.indexOf(key, i + 1)) {
    const end = i + key.length;
    if (i && !isLoosePhraseSeparatorChar(text[i - 1]) && !shouldJoinAdjacentSourceTokens(text[i - 1], key)) continue;
    if (end === text.length || isLoosePhraseSeparatorChar(text[end]) || shouldJoinAdjacentSourceTokens(key, text[end])) return true;
  }
  return false;
}

export const TREATMENT_START_SYSTEM = "http://hl7.org/fhir/evidence-variable-event";
/** A treatment-start label names a particular start only when it says more
 * than the anchor itself, in interchange or the selected stock wording. */
export function genericTreatmentStartLabel(label: string, stock?: string): boolean {
  const key = label.trim().toLowerCase();
  return key === "start of treatment" || key === stock?.toLowerCase();
}

export function genericTreatmentStartDisplay(coding: FhirCoding | FhirR6Coding): boolean {
  return coding.system === TREATMENT_START_SYSTEM && coding.code === "treatment-start" &&
    !!coding.display && genericTreatmentStartLabel(coding.display);
}

export function stockRouteLabel(route: RouteCode, text: string): boolean {
  const key = normalizeLoosePhraseKey(text);
  if (stockRouteKey(route, key)) return true;
  const split = key.indexOf(" ");
  return split > 0 && lexicalVocabulary.routeGovernors.indexOf(key.slice(0, split)) >= 0 &&
    stockRouteKey(route, key.slice(split + 1));
}

function stockRouteKey(route: RouteCode, key: string): boolean {
  const stock = DEFAULT_ROUTE_SYNONYMS[key];
  const localized = lexicalVocabulary.routeLexicon.labels as Record<string, readonly string[]>;
  return (localized[route]?.indexOf(key) ?? -1) >= 0 || stock?.code === route && stock.text === ROUTE_TEXT[route] ||
    key === ROUTE_TEXT[route]?.toLowerCase() || key === ROUTE_SNOMED[route].display.toLowerCase();
}

/** Resolve the specific technique before choosing a language. A generic
 * route name is not a translation of a specific administration method. */
export function retainedRouteQualification(
  codings: readonly (FhirCoding | FhirR6Coding)[] | undefined, route: RouteCode | undefined,
  locale: string, text: string | undefined, hasNativeRouteWording: typeof import("./i18n").hasNativeRouteWording
): { text: string; scalar?: FhirR6PrimitiveElement; translated?: boolean } | undefined {
  if (!codings?.length) return undefined;
  const independent = (content: string) => {
    if (!route) return true;
    const candidate = normalizeLoosePhraseKey(content), alias = DEFAULT_ROUTE_SYNONYMS[candidate];
    return !(alias && alias.code !== route || stockRouteLabel(route, candidate));
  };
  if (text !== undefined && (!route || !stockRouteLabel(route, text))) return undefined;
  let fallback: { text: string; scalar?: FhirR6PrimitiveElement } | undefined;
  let companion: { text: string; translated?: boolean; source?: FhirR6PrimitiveElement } | undefined;
  for (const coding of codings) {
    const coded = coding.code && codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM
      ? ROUTE_BY_SNOMED[coding.code as SNOMEDCTRouteCodes] : undefined;
    const compatibleGeneralIv = Boolean(coded === RouteCode["Intravenous route"] && route && IV_REFINEMENT_ROUTES.has(route));
    if (coded && route && coded !== route && !compatibleGeneralIv) continue;
    const codingIndependent = compatibleGeneralIv
      ? (content: string) => {
          const candidate = normalizeLoosePhraseKey(content), alias = DEFAULT_ROUTE_SYNONYMS[candidate];
          return !(alias && alias.code !== route && alias.code !== coded ||
            stockRouteLabel(route!, candidate) || stockRouteLabel(coded!, candidate));
        }
      : independent;
    const display = coding.display?.trim();
    const selected = getPrimitiveTranslation(coding._display, locale, codingIndependent) ??
      localizedValue(coding.i18n, locale);
    const translated = selected !== undefined && codingIndependent(selected);
    if (display && codingIndependent(display)) {
      if (translated) return { text: selected, translated: true };
      fallback ??= { text: display, scalar: coding._display };
      continue;
    }
    if (compatibleGeneralIv) continue;
    const phrase = firstTranslationContent(coding._display, independent) ?? (translated ? selected : undefined);
    if (!phrase) continue;
    // A generic scalar can have a qualified primitive companion, such as
    // the existing IV line. It cannot displace a separate technique.
    if (!display) {
      if (translated) return { text: selected, translated: true };
      fallback ??= { text: phrase };
    } else {
      // A selected technique can accompany the route when the locale
      // independently realizes that stock route. Otherwise the concept
      // retains priority unless the source also establishes a qualification.
      const source = getPrimitiveTranslation(coding._display, "en", independent) ?? localizedValue(coding.i18n, "en");
      if (text !== undefined && (!source || !independent(source)) &&
          (!route || !stockRouteLabel(route, display) || !hasNativeRouteWording(locale, route, text))) continue;
      const label = translated ? { text: selected, translated: true, source: coding._display } : { text: phrase };
      if (!companion || translated && !companion.translated) companion = label;
    }
  }
  // Independent whole-route wording returned above. Repeated stock text
  // does not cover a separate qualification on the coded display.
  if (fallback && companion?.translated && companion.source &&
      firstTranslationContent(companion.source, text =>
        normalizeLoosePhraseKey(fallback!.text) === normalizeLoosePhraseKey(text))) return companion;
  return fallback ?? companion;
}

/** A stock route scalar cannot consume a distinct administration technique. */
export function routePrimitiveQualification(
  text: string | undefined, element: FhirPrimitiveElement | FhirR6PrimitiveElement | undefined,
  code: RouteCode | undefined, codings: readonly (FhirCoding | FhirR6Coding)[] | undefined, locale: string
): { text: string; translated: boolean } | undefined {
  if (!element || (text?.trim() && (!code || !stockRouteLabel(code, text)))) return undefined;
  const specific = firstTranslationContent(element, label => !code || !stockRouteLabel(code, label));
  if (!specific) return undefined;
  // Only a Coding that supplies this same technique may translate it.
  const matches = (label: string) => Boolean(firstTranslationContent(element, candidate =>
    (!code || !stockRouteLabel(code, candidate)) &&
    normalizeLoosePhraseKey(label) === normalizeLoosePhraseKey(candidate)));
  for (const coding of codings ?? []) {
    if (!coding._display) continue;
    const coded = coding.code && codingSystemWithSnomedDefault(coding) === SNOMED_SYSTEM
      ? ROUTE_BY_SNOMED[coding.code as SNOMEDCTRouteCodes] : undefined;
    if (code && coded && coded !== code) continue;
    if (!(coding.display && matches(coding.display)) && !firstTranslationContent(coding._display, matches)) continue;
    const selected = getPrimitiveTranslation(coding._display, locale, label => {
      const alias = DEFAULT_ROUTE_SYNONYMS[normalizeLoosePhraseKey(label)];
      return !code || !stockRouteLabel(code, label) && (!alias || alias.code === code);
    });
    if (selected) return { text: selected, translated: true };
  }
  const local = getPrimitiveTranslation(element, locale, label => !code || !stockRouteLabel(code, label));
  return local ? { text: local, translated: true } : { text: specific, translated: false };
}

/** Resolve whole-concept wording separately from the selected coded-route label. */
/** Classify selected route wording only; never assign this code to an order. */
export function routeWordingCode(
  coding: FhirCoding | FhirR6Coding | undefined, wholeTranslation: string | undefined,
  code: RouteCode | undefined, locale: string, recognizedText = false
): RouteCode | undefined {
  const selectedWording = wholeTranslation ?? routeCodingTranslation(coding, locale);
  // A clinic identifier supplies no standard code. An exact display match
  // still identifies generic wording for this route, without recoding it.
  let labelCode = code ?? (coding?.display
    ? DEFAULT_ROUTE_SYNONYMS[normalizeLoosePhraseKey(coding.display)]?.code : undefined);
  // A qualified clinic label may have only a stock translation. Use it
  // to classify wording, without assigning a standard code to the order.
  if (!labelCode && selectedWording && (recognizedText || coding &&
      (coding.display || routeCodingTranslation(coding, locale) || firstTranslationContent(coding._display)))) {
    const key = normalizeLoosePhraseKey(selectedWording);
    labelCode = DEFAULT_ROUTE_SYNONYMS[key]?.code;
    if (!labelCode) for (const route in lexicalVocabulary.routeLexicon.labels) {
      if (stockRouteLabel(route as RouteCode, key)) {
        labelCode = route as RouteCode;
        break;
      }
    }
  }
  return labelCode;
}

export function routeDisplayForFormat(
  route: { text?: string; _text?: FhirPrimitiveElement | FhirR6PrimitiveElement;
    coding?: readonly (FhirCoding | FhirR6Coding)[] } | undefined,
  code: RouteCode | undefined, locale: string, hasNativeRouteWording: typeof import("./i18n").hasNativeRouteWording
): string | { codingDisplay: string } | undefined {
  if (!route) return undefined;
  const translated = route._text && getPrimitiveTranslation(route._text, locale);
  const coding = routeCodingForDisplay(route.coding, locale, code);
  const selectedWording = translated ?? routeCodingTranslation(coding, locale);
  // An uncoded route can still name a registered technique. Classify its
  // wording before a generic translation; this never adds Coding to the order.
  const scalar = route.text?.trim() || translated;
  const textCode = !code && !coding && scalar
    ? DEFAULT_ROUTE_SYNONYMS[normalizeLoosePhraseKey(scalar)]?.code : undefined;
  const qualifiedText = !textCode && !code && !coding && !!route.text && !!translated &&
    hasNativeRouteWording(locale, undefined, route.text);
  const labelCode = routeWordingCode(coding, translated, code, locale, qualifiedText) ?? textCode;
  if (translated !== undefined && (!labelCode || !stockRouteLabel(labelCode, translated))) return translated;
  if (!code && labelCode) {
    const specific = routePrimitiveQualification(route.text, route._text, labelCode, route.coding, locale);
    if (specific) return { codingDisplay: specific.text };
  }
  if (!code && labelCode && selectedWording !== undefined) {
    const separateText = route.text === coding?.display ? undefined : route.text;
    const retained = retainedRouteQualification(route.coding, labelCode, locale, separateText, hasNativeRouteWording);
    if (retained) {
      const aliases = (lexicalVocabulary.routeLexicon.labels as Record<string, readonly string[]>)[labelCode];
      const namesRoute = wordingIncludesLabel(retained.text, selectedWording) ||
        aliases?.some(alias => wordingIncludesLabel(retained.text, alias));
      return { codingDisplay: namesRoute ? retained.text : selectedWording + " (" + retained.text + ")" };
    }
    if (!route.text || stockRouteLabel(labelCode, route.text)) return selectedWording;
  }
  if (code) {
    // The whole route can specify an additional site or technique even
    // when its scalar is generic and its Coding names a broader method.
    // An exact stock label cannot displace a regional or language-level
    // translation of the supplied technique.
    if (route._text && (!route.text?.trim() || stockRouteLabel(code, route.text))) {
      const selected = getPrimitiveTranslation(route._text, locale, label => !stockRouteLabel(code, label));
      if (selected) return selected;
    }
    const specific = routePrimitiveQualification(route.text, route._text, code, route.coding, locale);
    if (specific) return { codingDisplay: specific.text };
    const retained = retainedRouteQualification(route.coding, code, locale, route.text, hasNativeRouteWording);
    if (retained) return { codingDisplay: retained.text };
    if (route.text && !stockRouteLabel(code, route.text)) return route.text;
    if (translated !== undefined) return translated;
    if (route.text !== undefined) return route.text;
    const codingDisplay = routeCodingTranslation(coding, locale);
    if (codingDisplay !== undefined) {
      return stockRouteLabel(code, codingDisplay) && hasNativeRouteWording(locale, code, codingDisplay)
        ? undefined : { codingDisplay };
    }
    const display = coding?.display;
    const registered = display && DEFAULT_ROUTE_SYNONYMS[normalizeLoosePhraseKey(display)];
    // Exact stock aliases are already expressed by the code. A complete
    // authored qualifier or technique keeps the existing route-label owner.
    if (display && !(registered && registered.text === ROUTE_TEXT[registered.code]) &&
        display.toLowerCase() !== ROUTE_SNOMED[code].display.toLowerCase()) return { codingDisplay: display };
    return undefined;
  }
  const text = route.text !== undefined && route.text !== coding?.display ? route.text
    : routeCodingTranslation(coding, locale) ?? route.text ?? coding?.display;
  return text?.trim() ? text : firstTranslationContent(route._text) ?? firstTranslationContent(coding?._display);
}

export interface RouteSynonym {
  code: RouteCode;
  text: string;
}

export const DEFAULT_ROUTE_SYNONYMS: Record<string, RouteSynonym> = (() => {
  const map: Record<string, RouteSynonym> = {};
  for (const entry of lexicalVocabulary.routeLexicon.synonyms) {
    const code = entry.code as RouteCode;
    for (const surface of entry.forms) map[surface] = { code, text: entry.retainText ? surface : ROUTE_TEXT[code] };
  }
  return map;
})();

/**
 * Normalizes body-site phrases into lookup keys by trimming, lower-casing, and
 * collapsing whitespace. Custom site maps should normalize their keys with the
 * same logic to ensure consistent lookups.
 */
export function normalizeBodySiteKey(value: string): string {
  return normalizeLoosePhraseKey(value);
}

type BodySiteSnomedSourceEntry = {
  names: string[];
  /** Exact reverse-code wording, independent of accepted forward alias order. */
  preferredForCode?: boolean;
  definition: BodySiteDefinition;
};

interface LateralizableBodySiteDefinition {
  text: string;
  pluralText: string;
  code: string;
  display: string;
  englishNames: string[];
  pluralEnglishNames: string[];
  localeNames: Record<string, string[]>;
  routeHint?: RouteCode;
}

/** Canonical laterality metadata shared by anatomical lookup and realization. */
/** Declarative per-locale word-boundary policy for anatomical laterality terms. */
export const BODY_SITE_LATERALITY_WORD_BOUNDARIES: Readonly<Record<string, boolean>> = {
  en: true,
  th: false
};

export const BODY_SITE_LATERALITIES = [
  {
    textPrefix: "left",
    englishPrefix: "left",
    localeSuffixes: { th: ["ซ้าย"] },
    localeWords: { en: ["left"], th: ["ซ้าย"] } as Readonly<Record<string, readonly string[]>>,
    code: SNOMED_CT_LEFT_QUALIFIER_CODE,
    display: SNOMED_CT_LEFT_QUALIFIER_DISPLAY
  },
  {
    textPrefix: "right",
    englishPrefix: "right",
    localeSuffixes: { th: ["ขวา"] },
    localeWords: { en: ["right"], th: ["ขวา"] } as Readonly<Record<string, readonly string[]>>,
    code: SNOMED_CT_RIGHT_QUALIFIER_CODE,
    display: SNOMED_CT_RIGHT_QUALIFIER_DISPLAY
  },
  {
    textPrefix: "both",
    englishPrefix: "both",
    localeSuffixes: { th: ["ทั้งสองข้าง", "สองข้าง"] },
    localeWords: { en: ["both"], th: ["ทั้งสองข้าง", "สองข้าง"] } as Readonly<Record<string, readonly string[]>>,
    code: SNOMED_CT_BILATERAL_QUALIFIER_CODE,
    display: SNOMED_CT_BILATERAL_QUALIFIER_DISPLAY
  }
] as const;

/** Read canonical anatomical laterality from the same vocabulary that creates it. */
export function splitBodySiteLaterality(text: string): {
  baseText: string; lateralityCode: string; localeSuffixes: Readonly<Record<string, readonly string[]>>
} | undefined {
  for (const laterality of BODY_SITE_LATERALITIES) {
    const prefix = laterality.textPrefix + " ";
    if (text.startsWith(prefix)) return { baseText: text.slice(prefix.length),
      lateralityCode: laterality.code, localeSuffixes: laterality.localeSuffixes };
  }
  return undefined;
}

const LATERALIZABLE_DIGIT_BODY_SITES: LateralizableBodySiteDefinition[] = [
  {
    text: "thumb",
    pluralText: "thumbs",
    code: "76505004",
    display: "Thumb",
    englishNames: ["thumb"],
    pluralEnglishNames: ["thumbs"],
    localeNames: { th: ["นิ้วโป้ง", "นิ้วโป้งมือ", "นิ้วหัวแม่มือ", "หัวแม่มือ"] }
  },
  {
    text: "index finger",
    pluralText: "index fingers",
    code: "83738005",
    display: "Index finger",
    englishNames: ["index finger"],
    pluralEnglishNames: ["index fingers"],
    localeNames: { th: ["นิ้วชี้", "นิ้วชี้มือ"] }
  },
  {
    text: "middle finger",
    pluralText: "middle fingers",
    code: "65531009",
    display: "Middle finger",
    englishNames: ["middle finger"],
    pluralEnglishNames: ["middle fingers"],
    localeNames: { th: ["นิ้วกลาง", "นิ้วกลางมือ"] }
  },
  {
    text: "ring finger",
    pluralText: "ring fingers",
    code: "82002001",
    display: "Ring finger",
    englishNames: ["ring finger"],
    pluralEnglishNames: ["ring fingers"],
    localeNames: { th: ["นิ้วนาง", "นิ้วนางมือ"] }
  },
  {
    text: "little finger",
    pluralText: "little fingers",
    code: "12406000",
    display: "Little finger",
    englishNames: ["little finger", "pinky", "pinkie"],
    pluralEnglishNames: ["little fingers", "pinkies"],
    localeNames: { th: ["นิ้วก้อย", "นิ้วก้อยมือ"] }
  },
  {
    text: "great toe",
    pluralText: "great toes",
    code: "78883009",
    display: "Great toe",
    englishNames: ["great toe", "big toe"],
    pluralEnglishNames: ["great toes", "big toes"],
    localeNames: { th: ["นิ้วโป้งเท้า", "นิ้วหัวแม่เท้า", "หัวแม่เท้า"] }
  },
  {
    text: "second toe",
    pluralText: "second toes",
    code: "55078004",
    display: "Second toe",
    englishNames: ["second toe", "2nd toe"],
    pluralEnglishNames: ["second toes", "2nd toes"],
    localeNames: { th: ["นิ้วชี้เท้า"] }
  },
  {
    text: "third toe",
    pluralText: "third toes",
    code: "78132007",
    display: "Third toe",
    englishNames: ["third toe", "3rd toe"],
    pluralEnglishNames: ["third toes", "3rd toes"],
    localeNames: { th: ["นิ้วกลางเท้า"] }
  },
  {
    text: "fourth toe",
    pluralText: "fourth toes",
    code: "80349001",
    display: "Fourth toe",
    englishNames: ["fourth toe", "4th toe"],
    pluralEnglishNames: ["fourth toes", "4th toes"],
    localeNames: { th: ["นิ้วนางเท้า"] }
  },
  {
    text: "fifth toe",
    pluralText: "fifth toes",
    code: "39915008",
    display: "Fifth toe",
    englishNames: ["fifth toe", "5th toe", "little toe"],
    pluralEnglishNames: ["fifth toes", "5th toes", "little toes"],
    localeNames: { th: ["นิ้วก้อยเท้า"] }
  }
];

function buildLateralizedDigitBodySiteEntries(): BodySiteSnomedSourceEntry[] {
  const entries: BodySiteSnomedSourceEntry[] = [];
  for (const site of LATERALIZABLE_DIGIT_BODY_SITES) {
    for (const laterality of BODY_SITE_LATERALITIES) {
      const isBilateral = laterality.textPrefix === "both";
      const text = `${laterality.textPrefix} ${isBilateral ? site.pluralText : site.text}`;
      const englishNames = isBilateral ? site.pluralEnglishNames : site.englishNames;
      const names = englishNames.map((name) => `${laterality.englishPrefix} ${name}`);
      for (const locale of Object.keys(site.localeNames)) {
        const suffixes = laterality.localeSuffixes[locale as keyof typeof laterality.localeSuffixes] ?? [];
        for (const name of site.localeNames[locale] ?? []) {
          for (const suffix of suffixes) names.push(`${name}${suffix}`);
        }
      }
      entries.push({
        names,
        definition: {
          coding: {
            system: SNOMED_SYSTEM,
            code: buildSnomedBodySiteLateralityPostcoordinationCode(
              site.code,
              laterality.code
            ),
            display: text
          },
          text,
          routeHint: site.routeHint ?? RouteCode["Topical route"]
        }
      });
    }
  }
  return entries;
}

export const DEFAULT_BODY_SITE_SNOMED_SOURCE: BodySiteSnomedSourceEntry[] = [
    {
      names: ["eye", "eyes", "ตา"],
      definition: {
        coding: { code: "81745001", display: "Eye" },
        text: "eye",
        i18n: { th: "ตา" },
        routeHint: RouteCode["Ophthalmic route"]
      }
    },
    {
      names: ["left eye", "left eye structure", "ตาซ้าย", "ตาข้างซ้าย"],
      definition: {
        coding: { code: "1290031003", display: "Structure of left eye proper" },
        text: "left eye",
        i18n: { th: "ตาซ้าย" },
        routeHint: RouteCode["Ophthalmic route"]
      }
    },
    {
      names: ["right eye", "right eye structure", "ตาขวา", "ตาข้างขวา"],
      definition: {
        coding: { code: "1290032005", display: "Structure of right eye proper" },
        text: "right eye",
        i18n: { th: "ตาขวา" },
        routeHint: RouteCode["Ophthalmic route"]
      }
    },
    {
      names: ["both eyes", "bilateral eyes", "each eye", "ตาทั้งสองข้าง", "ตาสองข้าง", "สองตา",
        "ตา 2 ข้าง", "ตา2ข้าง", "ตา สอง ข้าง", "ตา ๒ ข้าง", "ตา๒ข้าง", "ตาข้างละ", "ตา ข้างละ", "ตาแต่ละข้าง"],
      definition: {
        coding: { code: "40638003", display: "Structure of both eyes" },
        text: "both eyes",
        administrationTargetCount: 2,
        perTargetText: "each eye",
        perTargetI18n: { th: "ตาข้างละ" },
        pairedDoseScopeI18n: { en: "each", th: "ข้างละ" },
        i18n: { th: "ตาทั้งสองข้าง" },
        routeHint: RouteCode["Ophthalmic route"]
      }
    },
    {
      names: ["ear", "inside ear", "หู"],
      definition: {
        coding: { code: "117590005", display: "Ear-related structure" },
        text: "ear",
        routeHint: RouteCode["Otic route"]
      }
    },
    {
      names: [
        "ears",
        "both ears",
        "bilateral ears",
        "each ear",
        "inside ears",
        "หูทั้งสองข้าง",
        "หูสองข้าง",
        "หูข้างละ"
      ],
      definition: {
        coding: { code: "34338003", display: "Both ears" },
        text: "both ears",
        administrationTargetCount: 2,
        perTargetText: "each ear",
        i18n: { th: "หูทั้งสองข้าง" },
        perTargetI18n: { th: "หูข้างละ" },
        pairedDoseScopeI18n: { en: "each", th: "ข้างละ" },
        routeHint: RouteCode["Otic route"]
      }
    },
    {
      names: [
        "ear canal",
        "inside ear canal",
        "external auditory canal",
        "external ear canal"
      ],
      definition: {
        coding: { code: "181178004", display: "Entire external auditory canal" },
        text: "ear canal",
        routeHint: RouteCode["Otic route"]
      }
    },
    {
      names: [
        "ear canals",
        "both ear canals",
        "each ear canal",
        "inside ear canals",
        "both external auditory canals",
        "each external auditory canal"
      ],
      definition: {
        coding: { code: "181178004", display: "Entire external auditory canal" },
        text: "both ear canals",
        administrationTargetCount: 2,
        routeHint: RouteCode["Otic route"]
      }
    },
    {
      names: ["left ear", "หูซ้าย", "หูข้างซ้าย"],
      definition: {
        coding: { code: "89644007", display: "Left ear" },
        text: "left ear",
        routeHint: RouteCode["Otic route"]
      }
    },
    {
      names: ["right ear", "หูขวา", "หูข้างขวา"],
      definition: {
        coding: { code: "25577004", display: "Right ear" },
        text: "right ear",
        routeHint: RouteCode["Otic route"]
      }
    },
    {
      names: ["left ear canal", "left external auditory canal"],
      definition: {
        coding: { code: "368588007", display: "Entire left external auditory canal" },
        text: "left ear canal",
        routeHint: RouteCode["Otic route"]
      }
    },
    {
      names: ["right ear canal", "right external auditory canal"],
      definition: {
        coding: { code: "368566007", display: "Entire right external auditory canal" },
        text: "right ear canal",
        routeHint: RouteCode["Otic route"]
      }
    },
    {
      names: ["nostril"],
      definition: {
        coding: { code: "1797002", display: "Naris" },
        text: "nostril",
        routeHint: RouteCode["Nasal route"]
      }
    },
    {
      names: ["left nostril", "left naris", "จมูกข้างซ้าย", "รูจมูกซ้าย"],
      definition: {
        coding: { code: "723608007", display: "Structure of left anterior naris" },
        i18n: { en: "left nostril", th: "รูจมูกซ้าย" },
        routeHint: RouteCode["Nasal route"]
      }
    },
    {
      names: ["right nostril", "right naris", "จมูกข้างขวา", "รูจมูกขวา"],
      definition: {
        coding: { code: "723609004", display: "Structure of right anterior naris" },
        i18n: { en: "right nostril", th: "รูจมูกขวา" },
        routeHint: RouteCode["Nasal route"]
      }
    },
    {
      names: [
        "nostrils",
        "both nostrils",
        "bilateral nostrils",
        "each nostril",
        "nares",
        "anterior nares",
        "รูจมูกทั้งสองข้าง",
        "จมูกข้างละ",
        "รูจมูกข้างละ"
      ],
      definition: {
        coding: { code: "244506005", display: "Anterior nares" },
        text: "both nostrils",
        administrationTargetCount: 2,
        perTargetText: "each nostril",
        perTargetI18n: { th: "รูจมูกข้างละ" },
        pairedDoseScopeI18n: { en: "each", th: "ข้างละ" },
        i18n: { th: "รูจมูกทั้งสองข้าง" },
        routeHint: RouteCode["Nasal route"]
      }
    },
    {
      names: ["nose", "จมูก"],
      definition: {
        coding: { code: "181195007", display: "Entire nose" },
        pairedOpeningCode: "1797002",
        i18n: { en: "nose", th: "จมูก" },
        routeHint: RouteCode["Nasal route"]
      }
    },
    {
      names: ["mouth"],
      definition: { coding: { code: "123851003", display: "Mouth region" }, routeHint: RouteCode["Oral route"] }
    },
    {
      names: ["tongue", "tongues"],
      definition: {
        coding: { code: "21974007", display: "Tongue" },
        i18n: { th: "ลิ้น" },
        routeHint: RouteCode["Sublingual route"]
      }
    },
    {
      names: ["lip", "lips", "ริมฝีปาก"],
      definition: {
        coding: { code: "48477009", display: "Lip structure" },
        text: "lip",
        i18n: { th: "ริมฝีปาก" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["cheek", "cheeks"],
      definition: {
        coding: { code: "60819002", display: "Buccal region of face" },
        routeHint: RouteCode["Buccal route"]
      }
    },
    {
      names: ["gum", "gums"],
      definition: {
        coding: {
          code: "362116001",
          display: "Entire gum and supporting structure of tooth"
        },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["tooth"],
      definition: { coding: { code: "38199008", display: "Tooth" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["teeth"],
      definition: { coding: { code: "1162715001", display: "All teeth" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["arm", "แขน"],
      definition: {
        coding: { code: "53120007", display: "Upper limb structure" },
        text: "arm",
        i18n: { th: "แขน" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left arm", "แขนซ้าย"],
      definition: {
        coding: { code: buildSnomedBodySiteLateralityPostcoordinationCode("53120007", SNOMED_CT_LEFT_QUALIFIER_CODE), display: "Left upper limb" },
        text: "left arm",
        i18n: { th: "แขนซ้าย" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right arm", "แขนขวา"],
      definition: {
        coding: { code: buildSnomedBodySiteLateralityPostcoordinationCode("53120007", SNOMED_CT_RIGHT_QUALIFIER_CODE), display: "Right upper limb" },
        text: "right arm",
        i18n: { th: "แขนขวา" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["upper arm", "ต้นแขน"],
      preferredForCode: true,
      definition: {
        coding: { code: "40983000", display: "Upper arm structure" },
        text: "upper arm",
        i18n: { th: "ต้นแขน" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["entire upper arm", "ต้นแขนทั้งหมด"],
      definition: {
        coding: { code: "302538001", display: "Entire upper arm" },
        text: "entire upper arm",
        i18n: { th: "ต้นแขนทั้งหมด" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left upper arm", "ต้นแขนซ้าย"],
      preferredForCode: true,
      definition: {
        coding: { code: "368208006", display: "Left upper arm structure" },
        text: "left upper arm",
        i18n: { th: "ต้นแขนซ้าย" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right upper arm", "ต้นแขนขวา"],
      preferredForCode: true,
      definition: {
        coding: { code: "368209003", display: "Right upper arm" },
        text: "right upper arm",
        i18n: { th: "ต้นแขนขวา" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["both arms", "bilateral arms"],
      definition: { coding: { code: buildSnomedBodySiteLateralityPostcoordinationCode("53120007", SNOMED_CT_BILATERAL_QUALIFIER_CODE), display: "Both upper limbs" },
        text: "both arms", i18n: { th: "แขนทั้งสองข้าง" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["both upper arms", "bilateral upper arms", "ต้นแขนทั้งสองข้าง"],
      definition: { coding: { code: "69273007", display: "Both upper arms" },
        text: "both upper arms", i18n: { th: "ต้นแขนทั้งสองข้าง" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["shoulder", "shoulders", "ไหล่", "ข้อไหล่"],
      definition: { coding: { code: "16982005", display: "Shoulder region structure" }, i18n: { en: "shoulder", th: "ไหล่" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left shoulder", "ไหล่ซ้าย", "ข้อไหล่ซ้าย", "ไหล่ข้างซ้าย", "ข้อไหล่ข้างซ้าย"],
      definition: { coding: { code: "91775009", display: "Left shoulder" }, i18n: { en: "left shoulder", th: "ไหล่ซ้าย" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right shoulder", "ไหล่ขวา", "ข้อไหล่ขวา", "ไหล่ข้างขวา", "ข้อไหล่ข้างขวา"],
      definition: { coding: { code: "91774008", display: "Right shoulder" }, i18n: { en: "right shoulder", th: "ไหล่ขวา" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["forearm"],
      definition: { coding: { code: "14975008", display: "Forearm" },
        text: "forearm", i18n: { th: "ปลายแขน" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left forearm"],
      definition: { coding: { code: "66480008", display: "Left forearm" },
        text: "left forearm", i18n: { th: "ปลายแขนซ้าย" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right forearm"],
      definition: { coding: { code: "64262003", display: "Right forearm" },
        text: "right forearm", i18n: { th: "ปลายแขนขวา" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["elbow", "ข้อศอก"],
      definition: { coding: { code: "127949000", display: "Elbow region structure" }, i18n: { en: "elbow", th: "ข้อศอก" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left elbow", "ข้อศอกซ้าย", "ข้อศอกข้างซ้าย"],
      definition: { coding: { code: "368148009", display: "Left elbow" }, i18n: { en: "left elbow", th: "ข้อศอกซ้าย" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right elbow", "ข้อศอกขวา", "ข้อศอกข้างขวา"],
      definition: { coding: { code: "368149001", display: "Right elbow" }, i18n: { en: "right elbow", th: "ข้อศอกขวา" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["both elbows", "bilateral elbows", "each elbow", "each of the elbows", "each of elbows", "ข้อศอกทั้งสองข้าง", "ข้อศอกข้างละ"],
      definition: {
        coding: {
          system: SNOMED_SYSTEM,
          code: buildSnomedBodySiteLateralityPostcoordinationCode(
            "127949000", SNOMED_CT_BILATERAL_QUALIFIER_CODE
          ),
          display: "Both elbows"
        },
        text: "both elbows",
        perTargetText: "each elbow",
        perTargetI18n: { th: "ข้อศอกข้างละ" },
        pairedDoseScopeI18n: { en: "each", th: "ข้างละ" },
        i18n: { th: "ข้อศอกทั้งสองข้าง" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["leg", "ขา"],
      definition: {
        coding: { code: "61685007", display: "Lower limb structure" },
        text: "leg",
        i18n: { th: "ขา" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left leg", "ขาซ้าย"],
      definition: {
        coding: { code: buildSnomedBodySiteLateralityPostcoordinationCode("61685007", SNOMED_CT_LEFT_QUALIFIER_CODE), display: "Left lower limb" },
        text: "left leg",
        i18n: { th: "ขาซ้าย" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right leg", "ขาขวา"],
      definition: {
        coding: { code: buildSnomedBodySiteLateralityPostcoordinationCode("61685007", SNOMED_CT_RIGHT_QUALIFIER_CODE), display: "Right lower limb" },
        text: "right leg",
        i18n: { th: "ขาขวา" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["both legs", "bilateral legs", "legs"],
      definition: { coding: { code: buildSnomedBodySiteLateralityPostcoordinationCode("61685007", SNOMED_CT_BILATERAL_QUALIFIER_CODE), display: "Both lower limbs" },
        text: "both legs", i18n: { th: "ขาทั้งสองข้าง" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["lower leg", "ขาท่อนล่าง"],
      definition: { coding: { code: "362793004", display: "Entire lower leg, from knee to ankle" },
        text: "lower leg", i18n: { th: "ขาท่อนล่าง" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left lower leg", "ขาท่อนล่างซ้าย"],
      definition: { coding: { code: "213384005", display: "Entire left lower leg" },
        text: "left lower leg", i18n: { th: "ขาท่อนล่างซ้าย" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right lower leg", "ขาท่อนล่างขวา"],
      definition: { coding: { code: "213289002", display: "Entire right lower leg" },
        text: "right lower leg", i18n: { th: "ขาท่อนล่างขวา" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["both lower legs", "ขาท่อนล่างทั้งสองข้าง", "bilateral lower legs", "lower legs"],
      definition: { coding: { code: "40927001", display: "Both lower legs" },
        text: "both lower legs", i18n: { th: "ขาท่อนล่างทั้งสองข้าง" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["calf", "น่อง"],
      definition: { text: "calf", i18n: { th: "น่อง" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left calf", "น่องซ้าย"],
      definition: { text: "left calf", i18n: { th: "น่องซ้าย" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right calf", "น่องขวา"],
      definition: { text: "right calf", i18n: { th: "น่องขวา" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["thigh", "ต้นขา"],
      definition: {
        coding: { code: "68367000", display: "Thigh" },
        text: "thigh",
        i18n: { th: "ต้นขา" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left thigh", "ต้นขาซ้าย"],
      definition: {
        coding: { code: "61396006", display: "Left thigh" },
        text: "left thigh",
        i18n: { th: "ต้นขาซ้าย" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right thigh", "ต้นขาขวา"],
      definition: {
        coding: { code: "11207009", display: "Right thigh" },
        text: "right thigh",
        i18n: { th: "ต้นขาขวา" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["knee", "เข่า", "ข้อเข่า", "หัวเข่า"],
      definition: { coding: { code: "72696002", display: "Knee region structure" }, i18n: { en: "knee", th: "เข่า" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left knee", "เข่าซ้าย", "ข้อเข่าซ้าย", "หัวเข่าซ้าย", "เข่าข้างซ้าย", "ข้อเข่าข้างซ้าย", "หัวเข่าข้างซ้าย"],
      definition: { coding: { code: "82169009", display: "Left knee" },
        i18n: { en: "left knee", th: "เข่าซ้าย" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right knee", "เข่าขวา", "ข้อเข่าขวา", "หัวเข่าขวา", "เข่าข้างขวา", "ข้อเข่าข้างขวา", "หัวเข่าข้างขวา"],
      definition: { coding: { code: "6757004", display: "Right knee" }, i18n: { en: "right knee", th: "เข่าขวา" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["both knees", "bilateral knees", "each knee", "each of the knees", "each of knees", "เข่าทั้งสองข้าง", "เข่าข้างละ"],
      definition: {
        coding: { code: "36701003", display: "Both knees" },
        text: "both knees",
        perTargetText: "each knee",
        i18n: { th: "เข่าทั้งสองข้าง" },
        perTargetI18n: { th: "เข่าข้างละ" },
        pairedDoseScopeI18n: { en: "each", th: "ข้างละ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["wrist", "ข้อมือ"],
      definition: { coding: { code: "8205005", display: "Wrist region structure" }, i18n: { en: "wrist", th: "ข้อมือ" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left wrist", "ข้อมือซ้าย", "ข้อมือข้างซ้าย"],
      definition: { coding: { code: "5951000", display: "Structure of left wrist" }, i18n: { en: "left wrist", th: "ข้อมือซ้าย" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right wrist", "ข้อมือขวา", "ข้อมือข้างขวา"],
      definition: { coding: { code: "9736006", display: "Structure of right wrist" }, i18n: { en: "right wrist", th: "ข้อมือขวา" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["ankle", "ข้อเท้า"],
      definition: { coding: { code: "344001", display: "Ankle region structure" }, i18n: { en: "ankle", th: "ข้อเท้า" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left ankle", "ข้อเท้าซ้าย", "ข้อเท้าข้างซ้าย"],
      definition: { coding: { code: "51636004", display: "Structure of left ankle" }, i18n: { en: "left ankle", th: "ข้อเท้าซ้าย" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right ankle", "ข้อเท้าขวา", "ข้อเท้าข้างขวา"],
      definition: { coding: { code: "6685009", display: "Structure of right ankle" }, i18n: { en: "right ankle", th: "ข้อเท้าขวา" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["both ankles", "bilateral ankles", "each ankle", "each of the ankles", "each of ankles", "ข้อเท้าทั้งสองข้าง", "ข้อเท้าข้างละ"],
      definition: {
        coding: { code: "69948000", display: "Both ankles" },
        text: "both ankles",
        perTargetText: "each ankle",
        i18n: { th: "ข้อเท้าทั้งสองข้าง" },
        perTargetI18n: { th: "ข้อเท้าข้างละ" },
        pairedDoseScopeI18n: { en: "each", th: "ข้างละ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["hip", "สะโพก", "ข้อสะโพก"],
      definition: { coding: { code: "29836001", display: "Hip region structure" }, i18n: { en: "hip", th: "สะโพก" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left hip", "สะโพกซ้าย", "ข้อสะโพกซ้าย", "สะโพกข้างซ้าย", "ข้อสะโพกข้างซ้าย"],
      definition: { coding: { code: "287679003", display: "Left hip" }, i18n: { en: "left hip", th: "สะโพกซ้าย" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right hip", "สะโพกขวา", "ข้อสะโพกขวา", "สะโพกข้างขวา", "ข้อสะโพกข้างขวา"],
      definition: { coding: { code: "287579007", display: "Right hip" }, i18n: { en: "right hip", th: "สะโพกขวา" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["hand", "มือ"],
      definition: {
        coding: { code: "85562004", display: "Hand" },
        text: "hand",
        i18n: { th: "มือ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["hands"],
      definition: {
        coding: { code: "85562004", display: "Hand" },
        text: "hands",
        i18n: { en: "hands", th: "มือ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["both hands", "มือทั้งสองข้าง"],
      definition: {
        coding: { code: buildSnomedBodySiteLateralityPostcoordinationCode("85562004", SNOMED_CT_BILATERAL_QUALIFIER_CODE), display: "Both hands" },
        text: "both hands",
        i18n: { en: "both hands", th: "มือทั้งสองข้าง" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left hand", "มือซ้าย"],
      definition: {
        coding: { code: "85151006", display: "Left hand" },
        text: "left hand",
        i18n: { th: "มือซ้าย" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right hand", "มือขวา"],
      definition: {
        coding: { code: "78791008", display: "Right hand" },
        text: "right hand",
        i18n: { th: "มือขวา" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["finger"],
      definition: {
        coding: { code: "7569003", display: "Finger structure" },
        text: "finger",
        i18n: { th: "นิ้วมือ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["fingers"],
      definition: {
        coding: { code: "7569003", display: "Finger structure" },
        text: "fingers",
        i18n: { th: "นิ้วมือ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["fingertip", "finger tip", "ปลายนิ้ว", "ปลายนิ้วมือ"],
      definition: {
        coding: { code: "280424004", display: "Skin structure of fingertip" },
        text: "fingertip",
        i18n: { th: "ปลายนิ้ว" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["นิ้วมือ"],
      definition: {
        coding: { code: "7569003", display: "Finger structure" },
        text: "fingers",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["between fingers", "ระหว่างนิ้ว", "ระหว่างนิ้วมือ"],
      definition: {
        text: "between fingers",
        spatialRelation: {
          relationText: "between",
          targetText: "fingers",
          targetCoding: {
            system: SNOMED_SYSTEM,
            code: "7569003",
            display: "Finger structure"
          },
          sourceText: "between fingers"
        },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["thumb", "นิ้วโป้ง", "นิ้วโป้งมือ", "นิ้วหัวแม่มือ", "หัวแม่มือ"],
      definition: {
        coding: { code: "76505004", display: "Thumb" },
        text: "thumb",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["index finger", "นิ้วชี้", "นิ้วชี้มือ"],
      definition: {
        coding: { code: "83738005", display: "Index finger" },
        text: "index finger",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["middle finger", "นิ้วกลาง", "นิ้วกลางมือ"],
      definition: {
        coding: { code: "65531009", display: "Middle finger" },
        text: "middle finger",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["ring finger", "นิ้วนาง", "นิ้วนางมือ"],
      definition: {
        coding: { code: "82002001", display: "Ring finger" },
        text: "ring finger",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["little finger", "pinky", "pinkie", "นิ้วก้อย", "นิ้วก้อยมือ"],
      definition: {
        coding: { code: "12406000", display: "Little finger" },
        text: "little finger",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["toe", "toes"],
      definition: {
        coding: { code: "29707007", display: "Toe structure" },
        text: "toes",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["นิ้วเท้า"],
      definition: {
        coding: { code: "29707007", display: "Toe structure" },
        text: "toes",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["between toes", "ระหว่างนิ้วเท้า"],
      definition: {
        text: "between toes",
        spatialRelation: {
          relationText: "between",
          targetText: "toes",
          targetCoding: {
            system: SNOMED_SYSTEM,
            code: "29707007",
            display: "Toe structure"
          },
          sourceText: "between toes"
        },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["great toe", "big toe", "นิ้วโป้งเท้า", "นิ้วหัวแม่เท้า", "หัวแม่เท้า"],
      definition: {
        coding: { code: "78883009", display: "Great toe" },
        text: "great toe",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["second toe", "2nd toe", "นิ้วชี้เท้า"],
      definition: {
        coding: { code: "55078004", display: "Second toe" },
        text: "second toe",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["third toe", "3rd toe", "นิ้วกลางเท้า"],
      definition: {
        coding: { code: "78132007", display: "Third toe" },
        text: "third toe",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["fourth toe", "4th toe", "นิ้วนางเท้า"],
      definition: {
        coding: { code: "80349001", display: "Fourth toe" },
        text: "fourth toe",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["fifth toe", "5th toe", "little toe", "นิ้วก้อยเท้า"],
      definition: {
        coding: { code: "39915008", display: "Fifth toe" },
        text: "fifth toe",
        routeHint: RouteCode["Topical route"]
      }
    },
    ...buildLateralizedDigitBodySiteEntries(),
    {
      names: ["back of hand", "dorsum of hand"],
      definition: {
        coding: { code: "731077003", display: "Entire dorsum of hand" },
        text: "back of hand",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["backs of hands", "both backs of hands", "both dorsa of hands"],
      definition: {
        coding: { code: "731077003", display: "Entire dorsum of hand" },
        text: "both backs of hands",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["palm", "palm of hand", "palm of the hand", "ฝ่ามือ"],
      definition: {
        coding: { code: "731973001", display: "Entire palm (region)" },
        text: "palm",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["palms", "both palms"],
      definition: {
        coding: { code: "731973001", display: "Entire palm (region)" },
        text: "both palms",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["foot", "feet", "เท้า"],
      definition: {
        coding: { code: "56459004", display: "Foot" },
        text: "foot",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left foot", "เท้าซ้าย"],
      definition: {
        coding: { code: "22335008", display: "Left foot" },
        text: "left foot",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right foot", "เท้าขวา"],
      definition: {
        coding: { code: "7769000", display: "Right foot" },
        text: "right foot",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["abdomen", "abdominal", "belly", "ท้อง", "หน้าท้อง"],
      definition: {
        coding: { code: "302553009", display: "Entire abdomen" },
        text: "abdomen",
        i18n: { th: "ท้อง" },
        routeHint: RouteCode["Subcutaneous route"]
      }
    },
    {
      names: ["head", "หัว", "ศีรษะ"],
      definition: {
        coding: { code: "69536005", display: "Head structure" },
        text: "head",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["top of head"],
      definition: { text: "top of head", routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["back of head"],
      definition: {
        coding: { code: "182322006", display: "Entire back of head" },
        text: "back of head",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["sole", "sole of foot", "sole of the foot"],
      definition: {
        coding: { code: "731075006", display: "Entire sole of foot" },
        text: "sole of foot",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["soles", "both soles", "sole of feet", "soles of feet"],
      definition: {
        coding: { code: "731075006", display: "Entire sole of foot" },
        text: "both soles",
        administrationTargetCount: 2,
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["heel"],
      definition: {
        coding: { code: "362804005", display: "Entire heel" },
        text: "heel",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["heels", "both heels"],
      definition: {
        coding: { code: "362804005", display: "Entire heel" },
        text: "both heels",
        administrationTargetCount: 2,
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left heel"],
      definition: {
        coding: { code: "723606006", display: "Structure of left heel" },
        text: "left heel",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right heel"],
      definition: {
        coding: { code: "723607002", display: "Structure of right heel" },
        text: "right heel",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["back of foot", "dorsum of foot"],
      definition: {
        coding: { code: "731036002", display: "Entire dorsum of foot" },
        text: "back of foot",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["backs of feet", "both backs of feet", "both dorsa of feet"],
      definition: {
        coding: { code: "731036002", display: "Entire dorsum of foot" },
        text: "both backs of feet",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["affected ear", "affected ears", "หูข้างที่มีอาการ", "หูที่มีอาการ"],
      definition: {
        treatmentLocus: true,
        text: "affected ear",
        routeHint: RouteCode["Otic route"],
        i18n: { th: "หูข้างที่มีอาการ" }
      }
    },
    {
      names: ["affected eye", "affected eyes", "ตาข้างที่มีอาการ", "ตาที่มีอาการ"],
      definition: {
        treatmentLocus: true,
        text: "affected eye",
        routeHint: RouteCode["Ophthalmic route"],
        i18n: { th: "ตาข้างที่มีอาการ" }
      }
    },
    {
      names: [
        "affected area", "affected areas", "affected site",
        "painful area", "painful spot", "painful site", "area that hurts", "area that is painful", "where it hurts",
        "บริเวณที่เป็น", "บริเวณที่มีอาการ", "ที่มีอาการ",
        "บริเวณที่มีอาการปวด", "ตรงที่ปวด", "ที่ปวด"
      ],
      definition: {
        treatmentLocus: true,
        text: "affected area",
        administrationSiteReference: true,
        i18n: { th: "บริเวณที่มีอาการ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["lesion", "skin lesion", "รอยโรค"],
      definition: {
        treatmentLocus: true,
        coding: { code: "95324001", display: "Skin lesion" },
        text: "lesion",
        routeHint: RouteCode["Topical route"],
        i18n: { th: "รอยโรค" }
      }
    },
    {
      names: ["lesions", "skin lesions"],
      definition: {
        treatmentLocus: true,
        coding: { code: "95324001", display: "Skin lesion" },
        text: "lesions",
        routeHint: RouteCode["Topical route"],
        i18n: { th: "รอยโรค" }
      }
    },
    {
      names: ["open wound", "open wounds", "แผลเปิด"],
      definition: {
        treatmentLocus: true,
        coding: { system: "http://snomed.info/sct", code: "59091005", display: "Open wound" },
        text: "open wound",
        i18n: { th: "แผลเปิด" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["wound", "wounds", "แผล"],
      definition: {
        treatmentLocus: true,
        text: "wound",
        i18n: { th: "แผล" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["wart", "หูด"],
      definition: {
        treatmentLocus: true,
        text: "wart",
        i18n: { th: "หูด" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["warts"],
      definition: {
        treatmentLocus: true,
        text: "warts",
        i18n: { th: "หูด" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["spot", "spots", "acne spot", "acne spots", "จุด"],
      definition: {
        treatmentLocus: true,
        text: "spot",
        i18n: { th: "จุดที่มีอาการ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["acne lesion", "acne lesions", "รอยโรคสิว"],
      definition: {
        treatmentLocus: true,
        text: "acne lesion",
        i18n: { th: "รอยโรคสิว" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left head", "left side of head"],
      definition: { coding: { code: "64237003", display: "Structure of left half of head" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right head", "right side of head"],
      definition: { coding: { code: "29624005", display: "Structure of right half of head" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["back"],
      definition: { coding: { code: "77568009", display: "Back" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["chest", "หน้าอก"],
      definition: { text: "chest", i18n: { th: "หน้าอก" },
        coding: { code: "51185008", display: "Thoracic structure" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["chest wall"],
      definition: { coding: { code: "78904004", display: "Chest wall structure" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["breast"],
      definition: { coding: { code: "76752008", display: "Breast structure" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["left breast"],
      definition: { coding: { code: "80248007", display: "Left breast" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right breast"],
      definition: { coding: { code: "73056007", display: "Right breast" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["both breasts", "bilateral breasts", "each breast", "each of the breasts", "each of breasts", "เต้านมทั้งสองข้าง", "เต้านมข้างละ"],
      definition: {
        coding: { code: "63762007", display: "Both breasts" },
        text: "both breasts",
        perTargetText: "each breast",
        i18n: { th: "เต้านมทั้งสองข้าง" },
        perTargetI18n: { th: "เต้านมข้างละ" },
        pairedDoseScopeI18n: { en: "each", th: "ข้างละ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["axilla", "axillae", "armpit", "armpits", "รักแร้"],
      definition: {
        coding: { code: "34797008", display: "Axilla structure" },
        text: "axilla",
        i18n: { th: "รักแร้" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["axillary hair", "armpit hair", "armpit hairs", "underarm hair", "underarm hairs"],
      definition: {
        coding: { code: "75703003", display: "Structure of hair of axilla" },
        text: "axillary hair",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["groin", "ขาหนีบ"],
      definition: {
        coding: { code: "26893007", display: "Inguinal region structure" },
        text: "groin",
        i18n: { th: "ขาหนีบ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["groin and axilla", "groin and axillae", "axilla and groin", "ขาหนีบและรักแร้"],
      definition: {
        text: "groin and axilla",
        i18n: { th: "ขาหนีบและรักแร้" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["rash", "rash area", "ผื่น", "บริเวณผื่น"],
      definition: {
        text: "rash",
        i18n: { th: "บริเวณผื่น" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["face and eyes", "eyes and face", "ใบหน้าและดวงตา"],
      definition: {
        text: "face and eyes",
        i18n: { th: "บริเวณใบหน้าและดวงตา" }
      }
    },
    {
      names: ["nasal septum", "septum", "nasal septum structure", "ผนังกั้นจมูก"],
      definition: {
        coding: { code: "68426009", display: "Nasal septum structure" },
        text: "nasal septum",
        i18n: { th: "ผนังกั้นจมูก" },
        routeHint: RouteCode["Nasal route"]
      }
    },
    {
      names: [
        "interdigital spaces", "interdigital space",
        "interdigital web spaces", "interdigital web space", "web spaces", "web space",
        "ระหว่างร่องนิ้ว", "ร่องนิ้ว", "ซอกนิ้ว", "ระหว่างซอกนิ้ว"
      ],
      definition: {
        text: "interdigital spaces",
        i18n: { th: "ระหว่างร่องนิ้ว" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["scalp", "หนังศีรษะ", "ที่หนังศีรษะ"],
      definition: {
        coding: { code: "41695006", display: "Scalp" },
        text: "scalp",
        i18n: { th: "หนังศีรษะ" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["flank"],
      definition: {
        coding: { code: "58602004", display: "Flank" },
        text: "flank",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left flank"],
      definition: {
        coding: { code: "58602004", display: "Flank" },
        text: "left flank",
        spatialRelation: {
          relationText: "left side",
          relationCoding: {
            system: SNOMED_SYSTEM,
            code: "49370004",
            display: "Lateral"
          },
          targetText: "flank",
          targetCoding: {
            system: SNOMED_SYSTEM,
            code: "58602004",
            display: "Flank"
          },
          sourceText: "left flank"
        },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right flank"],
      definition: {
        coding: { code: "58602004", display: "Flank" },
        text: "right flank",
        spatialRelation: {
          relationText: "right side",
          relationCoding: {
            system: SNOMED_SYSTEM,
            code: "49370004",
            display: "Lateral"
          },
          targetText: "flank",
          targetCoding: {
            system: SNOMED_SYSTEM,
            code: "58602004",
            display: "Flank"
          },
          sourceText: "right flank"
        },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["face", "ใบหน้า"],
      definition: {
        coding: { code: "89545001", display: "Face" },
        text: "face",
        i18n: { th: "ใบหน้า" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["eyebrow", "brow"],
      definition: {
        coding: { code: "392262008", display: "Eyebrow structure" },
        text: "eyebrow",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["eyebrows", "brows"],
      definition: {
        coding: { code: "392262008", display: "Eyebrow structure" },
        text: "eyebrows",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left eyebrow", "left brow"],
      definition: {
        coding: { code: "722011002", display: "Structure of eyebrow of left eye region" },
        text: "left eyebrow",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right eyebrow", "right brow"],
      definition: {
        coding: { code: "722012009", display: "Structure of eyebrow of right eye region" },
        text: "right eyebrow",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: [
        "both eyebrows",
        "bilateral eyebrows",
        "each eyebrow",
        "left and right eyebrow",
        "left and right eyebrows",
        "right and left eyebrow",
        "right and left eyebrows",
        "left right eyebrow",
        "left right eyebrows"
      ],
      definition: {
        coding: {
          code: buildSnomedBodySiteLateralityPostcoordinationCode(
            "392262008",
            SNOMED_CT_BILATERAL_QUALIFIER_CODE
          ),
          display: "both eyebrows"
        },
        text: "both eyebrows",
        administrationTargetCount: 2,
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["eyebrow hair", "eyebrow hairs", "brow hair", "brow hairs"],
      definition: {
        coding: { code: "392261001", display: "Hair structure of eyebrow" },
        text: "eyebrow hair",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["eyelid", "eyelids"],
      definition: { coding: { code: "80243003", display: "Eyelid" }, routeHint: RouteCode["Ophthalmic route"] }
    },
    // Surface anatomical phrases without a verified specific SNOMED code.
    // The existing typed inside/outside locative grammar owns administration
    // relative to this structure; avoid assigning an invented site code.
    {
      names: ["lower eyelid", "lower lid"],
      definition: { text: "lower eyelid", i18n: { th: "เปลือกตาส่วนล่าง" }, internalRouteHint: RouteCode["Ophthalmic route"] }
    },
    {
      names: ["lower eyelids", "lower lids"],
      definition: { text: "lower eyelids", i18n: { th: "เปลือกตาส่วนล่าง" }, internalRouteHint: RouteCode["Ophthalmic route"] }
    },
    {
      names: ["left lower eyelid", "lower left eyelid", "left lower lid"],
      definition: { text: "left lower eyelid", internalRouteHint: RouteCode["Ophthalmic route"] }
    },
    {
      names: ["right lower eyelid", "lower right eyelid", "right lower lid"],
      definition: { text: "right lower eyelid", internalRouteHint: RouteCode["Ophthalmic route"] }
    },
    {
      names: ["forehead"],
      definition: { coding: { code: "52795006", display: "Forehead" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["temple", "temple region", "temporal region"],
      definition: { coding: { code: "450721000", display: "Temple region structure" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["temples", "both temples", "bilateral temples"],
      definition: {
        coding: { code: "362620003", display: "Entire temporal region" },
        text: "both temples",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left temple", "left temple region", "left temporal region"],
      definition: { coding: { code: "1373280005", display: "Left temple region" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["right temple", "right temple region", "right temporal region"],
      definition: { coding: { code: "1373281009", display: "Right temple region" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["chin"],
      definition: {
        coding: {
          code: "897081006",
          display: "Skin and/or subcutaneous tissue of chin"
        },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["neck", "คอ"],
      definition: {
        coding: { code: "45048000", display: "Neck" },
        text: "neck",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["buttock", "buttocks", "gluteal", "glute", "butt", "ass"],
      definition: { coding: { code: "46862004", display: "Buttock" }, routeHint: RouteCode["Intramuscular route"] }
    },
    {
      names: ["left buttock", "left gluteal", "left butt", "left ass"],
      definition: { coding: { code: "723979003", display: "Structure of left buttock" }, routeHint: RouteCode["Intramuscular route"] }
    },
    {
      names: ["right buttock", "right gluteal", "right butt", "right ass"],
      definition: { coding: { code: "723980000", display: "Structure of right buttock" }, routeHint: RouteCode["Intramuscular route"] }
    },
    {
      names: ["muscle", "muscles"],
      definition: {
        coding: {
          code: "362876008",
          display: "All skeletal and smooth muscles of the body"
        },
        routeHint: RouteCode["Intramuscular route"]
      }
    },
    {
      names: ["vein", "veins"],
      definition: { coding: { code: "181367001", display: "Entire vein" }, routeHint: RouteCode["Intravenous route"] }
    },
    {
      // Exact gender-neutral anatomical concept for a clinician's "external
      // intimate area" site; no inference of male/female structures.
      names: [
        "external intimate area",
        "external-intimate-area",
        "บริเวณภายนอกจุดซ่อนเร้น"
      ],
      definition: {
        coding: { code: "77142006", display: "External genitalia structure" },
        text: "external intimate area",
        i18n: { th: "บริเวณภายนอกจุดซ่อนเร้น" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: [
        "external genitalia",
        "external genitals",
        "external genital area",
        "external genital region",
        "genitals",
        "genitalia",
        "genital area",
        "genital region",
        "อวัยวะเพศภายนอก",
        "บริเวณอวัยวะเพศภายนอก",
        "ภายนอกบริเวณอวัยวะเพศ"
      ],
      definition: {
        coding: { code: "362207005", display: "Entire external genitalia" },
        text: "external genitalia",
        i18n: { en: "external genitalia", th: "บริเวณอวัยวะเพศภายนอก" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["vulva", "vulval", "vulvar", "vulval area", "vulvar area", "vulval region", "vulvar region"],
      definition: {
        coding: { code: "45292006", display: "Vulval structure" },
        text: "vulva",
        i18n: { th: "อวัยวะเพศหญิงภายนอก" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["external vulva", "external vulval area", "external vulvar area"],
      definition: {
        coding: { code: "45292006", display: "Vulval structure" },
        text: "external vulva",
        i18n: { th: "อวัยวะเพศหญิงภายนอก" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["vaginal opening", "vaginal introitus", "introitus of vagina", "ปากช่องคลอด", "บริเวณปากช่องคลอด"],
      definition: {
        coding: { code: "181446000", display: "Entire introitus of vagina" },
        text: "vaginal opening",
        i18n: { th: "ปากช่องคลอด" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["vagina", "vaginal", "ช่องคลอด", "บริเวณช่องคลอด"],
      definition: {
        coding: { code: "76784001", display: "Vagina" },
        text: "vagina",
        i18n: { th: "ช่องคลอด" },
        routeHint: RouteCode["Per vagina"]
      }
    },
    {
      names: ["penis", "penile"],
      definition: {
        coding: { code: "18911002", display: "Penis structure" },
        text: "penis",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["testis", "testicle", "testicles", "อัณฑะ", "ลูกอัณฑะ"],
      definition: {
        coding: { code: "40689003", display: "Testis" },
        text: "testis",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["left testis", "left testicle", "อัณฑะซ้าย", "ลูกอัณฑะซ้าย"],
      definition: {
        coding: { code: "63239009", display: "Left testis" },
        text: "left testis",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["right testis", "right testicle", "อัณฑะขวา", "ลูกอัณฑะขวา"],
      definition: {
        coding: { code: "15598003", display: "Right testis" },
        text: "right testis",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["rectum", "rectal", "ทวารหนัก"],
      definition: {
        coding: { code: "34402009", display: "Rectum" },
        text: "rectum",
        i18n: { th: "ทวารหนัก" },
        routeHint: RouteCode["Per rectum"]
      }
    },
    {
      names: ["anus"],
      definition: { coding: { code: "181262009", display: "Entire anus" }, routeHint: RouteCode["Per rectum"] }
    },
    {
      names: ["perineum"],
      definition: { coding: { code: "243990009", display: "Entire perineum" }, routeHint: RouteCode["Topical route"] }
    },
    {
      names: ["mustache", "moustache", "mustache hair", "moustache hair"],
      definition: {
        coding: { code: "256925006", display: "Structure of hair of mustache" },
        text: "mustache",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["beard", "beard hair", "facial hair"],
      definition: {
        coding: { code: "367576007", display: "Structure of beard hair" },
        text: "beard",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["pubic hair"],
      definition: {
        coding: { code: "75776007", display: "Structure of hair of pubis" },
        text: "pubic hair",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["skin", "ผิวหนัง", "ผิว"],
      definition: {
        coding: { code: "181469002", display: "Entire skin" },
        i18n: { th: "ผิวหนัง" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["hair", "เส้นผม", "ผม"],
      definition: {
        coding: { code: "386045008", display: "Hair structure (body structure)" },
        text: "hair",
        i18n: { th: "เส้นผม" },
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["joint"],
      definition: {
        coding: { code: "39352004", display: "Joint structure" },
        text: "joint",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["joints"],
      definition: {
        coding: { code: "81087007", display: "Joints" },
        text: "joints",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["finger joint", "finger joints"],
      definition: {
        coding: { code: "125682004", display: "Finger joint structure" },
        text: "finger joints",
        routeHint: RouteCode["Topical route"]
      }
    },
    {
      names: ["knuckle", "knuckles"],
      definition: {
        coding: { code: "70420003", display: "Metacarpophalangeal joint structure" },
        text: "knuckles",
        routeHint: RouteCode["Topical route"]
      }
    },
    ...([
      ["trunk", "ลำตัว", "torso"], ["whole body", "ทั่วร่างกาย", "entire body"],
      ["upper back", "หลังส่วนบน"], ["lower back", "หลังส่วนล่าง"],
      ["shin", "หน้าแข้ง"], ["shins", "หน้าแข้ง"], ["jaw", "ขากรรไกร"]
    ] as const).map(([text, th, ...synonyms]): BodySiteSnomedSourceEntry => ({
      names: [text, ...synonyms, ...(text === "shins" ? [] : [th])],
      definition: { text, i18n: { th }, routeHint: RouteCode["Topical route"] }
    }))
  ];

// "Arms, legs and trunk": a plain plural names the same structure as its singular.
for (const [singular, plural] of [
  ["arm", "arms"], ["upper arm", "upper arms"], ["forearm", "forearms"], ["elbow", "elbows"], ["wrist", "wrists"],
  ["hip", "hips"], ["knee", "knees"], ["calf", "calves"], ["ankle", "ankles"]
]) {
  const site = DEFAULT_BODY_SITE_SNOMED_SOURCE.find(({ names }) => names[0] === singular)!.definition;
  DEFAULT_BODY_SITE_SNOMED_SOURCE.push({ names: [plural],
    definition: { ...site, text: plural, i18n: { en: plural, th: site.i18n!.th } } });
}

export const DEFAULT_BODY_SITE_SNOMED = objectFromEntries(
  DEFAULT_BODY_SITE_SNOMED_SOURCE.reduce<Array<[
    string,
    BodySiteDefinition
  ]>>((entries, source) => {
    const { names, definition } = source;
    for (const name of names) {
      const key = normalizeBodySiteKey(name);
      if (!key) {
        continue;
      }
      entries.push([key, definition]);
    }
    // A paired site can name both sides followed by the dose qualifier.
    const pair = definition.pairedDoseScopeI18n?.th;
    if (pair && definition.i18n?.th) entries.push([definition.i18n.th + " " + pair, definition]);
    return entries;
  }, [])
) as Record<string, BodySiteDefinition>;

export const DEFAULT_BODY_SITE_HINTS = (() => {
  const hints = new Set<string>();
  const addPhrase = (phrase: string | undefined) => {
    const normalized = normalizeBodySiteKey(phrase ?? "");
    if (!normalized) {
      return;
    }
    for (const part of normalized.split(" ")) {
      if (part) {
        hints.add(part);
      }
    }
  };

  for (const [key, definition] of objectEntries(DEFAULT_BODY_SITE_SNOMED)) {
    addPhrase(key);
    if (definition.aliases) {
      for (const alias of definition.aliases) {
        addPhrase(alias);
      }
    }
  }

  return hints;
})();

type UnitSynonymMap = Record<string, string>;

interface UnitPrefixDefinition {
  canonical: string;
  abbreviations: readonly string[];
  names: readonly { singular: string; plural: string }[];
}

interface UnitBaseDefinition {
  canonical: string;
  abbreviations: readonly string[];
  names: readonly { singular: string; plural: string }[];
}

const UNIT_PREFIXES: readonly UnitPrefixDefinition[] = [
  { canonical: "", abbreviations: [""], names: [{ singular: "", plural: "" }] },
  {
    canonical: "m",
    abbreviations: ["m"],
    names: [{ singular: "milli", plural: "milli" }],
  },
  {
    canonical: "mc",
    abbreviations: ["mc", "µ", "μ", "u"],
    names: [{ singular: "micro", plural: "micro" }],
  },
  {
    canonical: "n",
    abbreviations: ["n"],
    names: [{ singular: "nano", plural: "nano" }],
  },
  {
    canonical: "k",
    abbreviations: ["k"],
    names: [{ singular: "kilo", plural: "kilo" }],
  },
];

const METRIC_UNIT_BASES: readonly UnitBaseDefinition[] = [
  {
    canonical: "g",
    abbreviations: ["g"],
    names: [
      { singular: "gram", plural: "grams" },
      { singular: "gramme", plural: "grammes" },
    ],
  },
  {
    canonical: "L",
    abbreviations: ["l"],
    names: [
      { singular: "liter", plural: "liters" },
      { singular: "litre", plural: "litres" },
    ],
  },
];

/** The registered English metric names are distinct from their symbols
 * and from non-English aliases with the same UCUM code. */
export function isEnglishMetricUnitName(unit: string): boolean {
  const word = unit.toLowerCase();
  for (const prefix of UNIT_PREFIXES) for (const name of prefix.names) {
    if (!word.startsWith(name.singular)) continue;
    const start = name.singular.length;
    const stem = word.slice(start && word[start] === "-" ? start + 1 : start);
    for (const base of METRIC_UNIT_BASES) for (const form of base.names)
      if (stem === form.singular || stem === form.plural) return true;
  }
  return false;
}

/** Read the same registered abbreviation spellings used by metric unit lookup. */
export function isMetricDoseUnitAbbreviation(unit: string): boolean {
  const key = unit.toLowerCase();
  for (const prefix of UNIT_PREFIXES) for (const base of METRIC_UNIT_BASES)
    for (const prefixAbbreviation of prefix.abbreviations) for (const baseAbbreviation of base.abbreviations) {
      const abbreviation = prefixAbbreviation + baseAbbreviation;
      if (key === abbreviation || key === abbreviation + "s") return true;
    }
  return false;
}

function assignUnitSynonym(map: UnitSynonymMap, key: string, canonical: string) {
  const normalized = key.trim().toLowerCase();
  if (!normalized || map[normalized]) {
    return;
  }
  map[normalized] = canonical;
}

function addMetricUnitSynonyms(map: UnitSynonymMap) {
  for (const prefix of UNIT_PREFIXES) {
    for (const base of METRIC_UNIT_BASES) {
      const canonical = `${prefix.canonical}${base.canonical}`;

      for (const prefixAbbrev of prefix.abbreviations) {
        for (const baseAbbrev of base.abbreviations) {
          if (!baseAbbrev) {
            continue;
          }
          const token = `${prefixAbbrev}${baseAbbrev}`;
          assignUnitSynonym(map, token, canonical);
          assignUnitSynonym(map, `${token}s`, canonical);
          if (token.endsWith(".")) {
            assignUnitSynonym(map, token.replace(/\.+$/, ""), canonical);
          }
        }
      }

      for (const prefixName of prefix.names) {
        for (const baseName of base.names) {
          const singular = `${prefixName.singular}${baseName.singular}`;
          const plural = `${prefixName.singular}${baseName.plural}`;
          const hyphenSingular = prefixName.singular
            ? `${prefixName.singular}-${baseName.singular}`
            : baseName.singular;
          const hyphenPlural = prefixName.singular
            ? `${prefixName.singular}-${baseName.plural}`
            : baseName.plural;

          assignUnitSynonym(map, singular, canonical);
          assignUnitSynonym(map, plural, canonical);
          assignUnitSynonym(map, hyphenSingular, canonical);
          assignUnitSynonym(map, hyphenPlural, canonical);
        }
      }
    }
  }
}

export const HOUSEHOLD_VOLUME_UNITS = ["tsp", "tbsp"] as const;

/** Authored unit definitions, lexical aliases and standard codes share one source.
 * A lexical label may keep its own spelling while sharing a semantic identity.
 * Pure dimensional factors (e.g. time in rates) are not medication doses.
 */
type UnitCodingSystem = "ucum" | "edqm" | "ema" | "ncit" | "snomed";
type RegisteredDoseUnit = DoseUnitTerminologyEntry & {
  coding?: readonly [UnitCodingSystem, string];
  /** Ordinary shorthand normalized by the parser and calculation labels.
   * Other aliases identify the unit without rewriting an authored label. */
  canonicalAliases?: string[];
  semanticUnit?: string;
  /** Reuse a wire coding without equating distinct authored dose labels. */
  codingOf?: string;
  calculationUnit?: string;
  /** Conversion to mg or mL, only for exact physical measures. */
  measure?: readonly ["mass" | "volume", number];
};
export const DOSE_UNIT_TERMINOLOGY = unitTerminologySource.terms as RegisteredDoseUnit[];
export function getRegisteredUnitAliases(entry: RegisteredDoseUnit): string[] {
  return [...(entry.canonicalAliases ?? []), ...(entry.aliases ?? [])];
}

const REGISTERED_UNITS = new Map(DOSE_UNIT_TERMINOLOGY.map((entry) => [entry.unit, entry]));
function unitCoding(entry: RegisteredDoseUnit): readonly [UnitCodingSystem, string] | undefined {
  const owner = entry.codingOf ?? entry.semanticUnit;
  return entry.coding ?? (owner ? REGISTERED_UNITS.get(owner)?.coding : undefined);
}

export function getRegisteredMeasure(unit: string): readonly ["mass" | "volume", number] | undefined {
  const entry = REGISTERED_UNITS.get(unit);
  return entry?.measure ?? (entry?.semanticUnit ? REGISTERED_UNITS.get(entry.semanticUnit)?.measure : undefined);
}

export const DEFAULT_UNIT_SYNONYMS: Record<string, string> = (() => {
  const map: UnitSynonymMap = {};
  for (const entry of DOSE_UNIT_TERMINOLOGY) {
    if (!entry.canonicalAliases) continue;
    for (const alias of [entry.unit, ...entry.canonicalAliases]) assignUnitSynonym(map, alias, entry.unit);
  }
  for (const entry of unitTerminologySource.lexicalOnly) {
    for (const alias of [entry.unit, ...entry.aliases]) assignUnitSynonym(map, alias, entry.unit);
  }
  addMetricUnitSynonyms(map);
  return map;
})();

// Derived indices, not independently authored unit registries.
const UCUM_DOSE_UNIT_CODES: Record<string, string> = {};
const EDQM_PRESENTATION_UNIT_CODES: Record<string, string> = {};
const EMA_PRESENTATION_UNIT_CODES: Record<string, string> = {};
const NCIT_PRODUCT_DOSE_UNIT_CODES: Record<string, string> = {};
const SNOMED_PRODUCT_DOSE_UNIT_CODES: Record<string, string> = {};
const UNIT_CODES_BY_SYSTEM = {
  ucum: UCUM_DOSE_UNIT_CODES,
  edqm: EDQM_PRESENTATION_UNIT_CODES,
  ema: EMA_PRESENTATION_UNIT_CODES,
  ncit: NCIT_PRODUCT_DOSE_UNIT_CODES,
  snomed: SNOMED_PRODUCT_DOSE_UNIT_CODES
} satisfies Record<UnitCodingSystem, Record<string, string>>;

/** Lookup an emitted UCUM dose code without confusing a physical measure
 * with a product or body-area qualifier that happens to have the same code. */
export const DOSE_UNIT_BY_UCUM_CODE = new Map<string, RegisteredDoseUnit>();
const UCUM_CALCULATION_UNITS = new Map<string, string>();
for (const entry of DOSE_UNIT_TERMINOLOGY) {
  const coding = unitCoding(entry);
  if (!coding) continue;
  const [system, code] = coding;
  UNIT_CODES_BY_SYSTEM[system][entry.unit] = code;
  if (system !== "ucum") continue;
  UCUM_DOSE_UNIT_CODES[code] = code;
  const current = DOSE_UNIT_BY_UCUM_CODE.get(code);
  // Prefer an exact physical-unit entry when labels share a code; otherwise
  // use the semantic owner rather than a display-only alias.
  if (!current || entry.unit === code || !current.coding && entry.coding) {
    DOSE_UNIT_BY_UCUM_CODE.set(code, entry);
  }
  if (entry.calculationUnit) UCUM_CALCULATION_UNITS.set(code, entry.calculationUnit);
}
for (const unit of unitTerminologySource.dimensionalFactors) UCUM_DOSE_UNIT_CODES[unit] = unit;

const EDQM_UNIT_BY_CODE = new Map<string, string>(
  objectEntries(EDQM_PRESENTATION_UNIT_CODES).map(([unit, code]): [string, string] => [code, unit])
);
const EMA_UNIT_BY_CODE = new Map<string, string>(
  objectEntries(EMA_PRESENTATION_UNIT_CODES).map(([unit, code]): [string, string] => [code, unit])
);
const NCIT_UNIT_BY_CODE = new Map<string, string>(
  objectEntries(NCIT_PRODUCT_DOSE_UNIT_CODES).map(([unit, code]): [string, string] => [code, unit])
);
const SNOMED_UNIT_BY_CODE = new Map<string, string>(
  objectEntries(SNOMED_PRODUCT_DOSE_UNIT_CODES).map(([unit, code]): [string, string] => [code, unit])
);

/** Remove non-dimensional UCUM annotations for comparison only.
 * Callers retain their own terminology, supported-unit and case rules. */
export function stripUcumAnnotations(code: string, ungroupSingletons = false): string {
  if (code.indexOf("{") < 0 && code.indexOf("(") < 0) return code;
  let index = 0;
  const stripGroup = (denominator = false): string => {
    const units: string[] = [];
    let factorStart = index, factor = "", operator = "";
    let wholeRateGroup: string | undefined;
    for (; index <= code.length; index++) {
      const char = code[index];
      if (char === "{") {
        const end = code.indexOf("}", index + 1);
        // Annotation text is opaque, including multiplication, division and parentheses.
        if (end >= 0) { index = end; continue; }
      }
      if (char === "(") {
        const groupedDenominator = denominator || code[index - 1] === "/";
        index++;
        const group = stripGroup(groupedDenominator);
        if (group) {
          // A complete outer rate group is redundant until another substantive
          // factor or exponent survives; annotation-only operands are unity.
          wholeRateGroup = !denominator && !units.length && !factor && group.includes("/") ? group : undefined;
          // Dimensional comparison may also remove singleton scalar groups.
          // Products, quotients and opaque suffixes retain their boundaries.
          factor += (groupedDenominator || ungroupSingletons) && code[index] === ")" &&
            !group.includes(".") && !group.includes("/")
            ? group : "(" + group + (code[index] === ")" ? ")" : "");
        }
        continue;
      }
      if (index === code.length || char === ")" || char === "/" || char === ".") {
        // An annotation-only operand is unity. UCUM multiplication and
        // division have equal precedence: retain each surviving operand's
        // own operator, so mg/{dose}.mL remains mg.mL rather than mg/mL.
        if (factor || index === factorStart) {
          if (!units.length && operator === "/") units.push("1");
          units.push((units.length ? operator : "") + factor);
        }
        // A rate's singleton numerator shares its bare dimension too. Keep
        // standalone scalar groups and substantive products/quotients intact.
        if (char === "/" && units.length === 1 && !units[0].includes(".") && !units[0].includes("/")) {
          let numerator = units[0];
          while (numerator.startsWith("(") && numerator.endsWith(")")) numerator = numerator.slice(1, -1);
          units[0] = numerator;
        }
        factor = "";
        factorStart = index + 1;
        if (index === code.length || char === ")") return units.length === 1 && wholeRateGroup !== undefined
          ? wholeRateGroup : units.join("");
        operator = char;
      } else {
        wholeRateGroup = undefined;
        factor += char;
      }
    }
    return units.join("");
  };
  const stripped = stripGroup();
  // An incomplete root walk must not discard substantive opaque suffixes.
  return index === code.length ? stripped : code;
}

/** Resolve standard codes and plain unit labels to the same calculation unit.
 * @param quantity A dose or limit quantity; its original display remains untouched.
 * @param includeOpaqueCode Retain an unknown code as a display/counting label.
 * Dimensional calculations disable that fallback, while still accepting authored
 * unit labels and explicit UCUM expressions outside the simple-unit lexicon.
 */
export function getDoseQuantityUnit(
  quantity: Pick<FhirR6Quantity, "system" | "code" | "unit" | "_system"> | undefined,
  includeOpaqueCode = true
): string {
  if (!quantity) return "";
  let code = quantity.code;
  // Calculation mode cannot infer a namespace from a metadata-only system.
  // Display mode and independently authored unit labels keep their fallbacks.
  const codeUsesUnitSpelling = quantity.system === "http://unitsofmeasure.org" ||
    (!quantity.system && (includeOpaqueCode || !quantity._system));
  if (!includeOpaqueCode && code && codeUsesUnitSpelling) {
    // Keep the authored code and display untouched.
    code = stripUcumAnnotations(code, true);
  }
  const fallbackCode = includeOpaqueCode || codeUsesUnitSpelling
    ? code : undefined;
  if (quantity.system === "http://standardterms.edqm.eu" && quantity.code) {
    return EDQM_UNIT_BY_CODE.get(quantity.code) ?? quantity.unit ?? fallbackCode ?? "";
  }
  if (quantity.system === "http://spor.ema.europa.eu/v1/lists/200000000014" && quantity.code) {
    return EMA_UNIT_BY_CODE.get(quantity.code) ?? quantity.unit ?? fallbackCode ?? "";
  }
  const recognizedUnit = (label: string | undefined, explicitUcum = false): string | undefined => {
    if (!label) return undefined;
    // The existing litre identity also applies before registered unit lookup.
    const comparisonCode = explicitUcum && label.indexOf("l") >= 0
      ? label.replace(/l(?=\/|$)/g, "L") : label;
    const calculationUnit = UCUM_CALCULATION_UNITS.get(comparisonCode);
    if (calculationUnit) return calculationUnit;
    const synonym = DEFAULT_UNIT_SYNONYMS[label.toLowerCase()];
    const canonical = synonym ?? label;
    // Recognized lexical units retain their canonical label even if no
    // standard unit code exists; unknown opaque codes still fall through.
    const standard = getStandardDoseUnitCoding(canonical);
    if (!standard) return synonym;
    // Clinical UCUM codes retain case-sensitive identity; display aliases
    // remain available for lexical labels without an explicit code system.
    if (explicitUcum && (standard.system !== "http://unitsofmeasure.org" ||
        standard.code !== label && standard.code !== comparisonCode)) return label;
    const measured = UCUM_DOSE_UNIT_CODES[canonical] ?? canonical;
    return UCUM_CALCULATION_UNITS.get(measured) ?? measured;
  };
  if (quantity.system === "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl" && quantity.code) {
    return recognizedUnit(quantity.unit) ?? NCIT_UNIT_BY_CODE.get(quantity.code) ?? quantity.unit ?? fallbackCode ?? "";
  }
  if (quantity.system === "http://snomed.info/sct" && quantity.code) {
    return recognizedUnit(quantity.unit) ?? SNOMED_UNIT_BY_CODE.get(quantity.code) ?? quantity.unit ?? fallbackCode ?? "";
  }
  // A foreign code must not override the authored unit as a UCUM spelling.
  // Keep the existing lexical and opaque-label fallbacks for imported quantities.
  const codedUnit = codeUsesUnitSpelling
    ? recognizedUnit(code, quantity.system === "http://unitsofmeasure.org") : undefined;
  const dimensionalCode = !includeOpaqueCode && quantity.system === "http://unitsofmeasure.org"
    ? code || undefined : undefined;
  return codedUnit ?? recognizedUnit(quantity.unit) ?? dimensionalCode ?? quantity.unit ?? fallbackCode ?? "";
}

/** Resolve a known dosage unit without changing its display or numerical value.
 * @param unit Canonical unit or supported synonym, including dimensional rates.
 * @param acceptUcumLabel Optional coverage check for the canonical whole label or
 * each registered rate factor, with its authored label. Physical coding alone
 * may omit wording retained by the formatter.
 */
export function getStandardDoseUnitCoding(unit: string | undefined,
  acceptUcumLabel?: (unit: string, code: string, authoredLabel: string) => boolean):
  { system: string; code: string } | undefined {
  if (!unit) return undefined;
  const canonical = DEFAULT_UNIT_SYNONYMS[unit.toLowerCase()] ?? unit;
  const presentation = EDQM_PRESENTATION_UNIT_CODES[canonical];
  if (presentation) return { system: "http://standardterms.edqm.eu", code: presentation };
  const emaPresentation = EMA_PRESENTATION_UNIT_CODES[canonical];
  if (emaPresentation) return {
    system: "http://spor.ema.europa.eu/v1/lists/200000000014",
    code: emaPresentation
  };
  const nciDoseUnit = NCIT_PRODUCT_DOSE_UNIT_CODES[canonical];
  if (nciDoseUnit) return {
    system: "http://ncicb.nci.nih.gov/xml/owl/EVS/Thesaurus.owl", code: nciDoseUnit
  };
  const snomedDoseUnit = SNOMED_PRODUCT_DOSE_UNIT_CODES[canonical];
  if (snomedDoseUnit) return {
    system: "http://snomed.info/sct", code: snomedDoseUnit
  };
  const measurable = UCUM_DOSE_UNIT_CODES[canonical];
  if (measurable) return !acceptUcumLabel || acceptUcumLabel(canonical, measurable, unit)
    ? { system: "http://unitsofmeasure.org", code: measurable } : undefined;
  if (!unit.includes("/")) return undefined;
  const terms = unit.split("/");
  const codes: string[] = [];
  for (const term of terms) {
    const normalized = DEFAULT_UNIT_SYNONYMS[term.toLowerCase()] ?? term;
    const code = UCUM_DOSE_UNIT_CODES[normalized];
    if (!code || acceptUcumLabel && !acceptUcumLabel(normalized, code, term)) return undefined;
    codes.push(code);
  }
  return { system: "http://unitsofmeasure.org", code: codes.join("/") };
}

export interface ProductFormHint {
  routeHint?: RouteCode;
}

export const PRODUCT_FORM_HINTS: Record<string, ProductFormHint> = {
  "nasal spray": { routeHint: RouteCode["Nasal route"] },
  inhaler: { routeHint: RouteCode["Respiratory tract route (qualifier value)"] },
  "metered dose inhaler": { routeHint: RouteCode["Respiratory tract route (qualifier value)"] },
  patch: { routeHint: RouteCode["Transdermal route"] },
  cream: { routeHint: RouteCode["Topical route"] },
  ointment: { routeHint: RouteCode["Topical route"] },
  gel: { routeHint: RouteCode["Topical route"] },
  lotion: { routeHint: RouteCode["Topical route"] },
  serum: { routeHint: RouteCode["Topical route"] },
  toner: { routeHint: RouteCode["Topical route"] },
  moisturizer: { routeHint: RouteCode["Topical route"] },
  shampoo: { routeHint: RouteCode["Topical route"] },
  sunscreen: { routeHint: RouteCode["Topical route"] },
  deodorant: { routeHint: RouteCode["Topical route"] },
  cleanser: { routeHint: RouteCode["Topical route"] },
  "face wash": { routeHint: RouteCode["Topical route"] },
  "body wash": { routeHint: RouteCode["Topical route"] },
  "body lotion": { routeHint: RouteCode["Topical route"] },
  "lip balm": { routeHint: RouteCode["Topical route"] },
  "spot treatment": { routeHint: RouteCode["Topical route"] },
  "makeup remover": { routeHint: RouteCode["Topical route"] },
  balm: { routeHint: RouteCode["Topical route"] },
  foam: { routeHint: RouteCode["Topical route"] }
};

export interface FrequencyDescriptor {
  code?: string;
  frequency?: number;
  frequencyMax?: number;
  period?: number;
  periodMax?: number;
  periodUnit?: FhirPeriodUnit;
  discouraged?: string;
  when?: EventTiming[];
}

export const TIMING_ABBREVIATIONS: Record<string, FrequencyDescriptor> = {
  qd: {
    code: "QD",
    frequency: 1,
    period: 1,
    periodUnit: FhirPeriodUnit.Day,
    discouraged: "QD"
  },
  qod: {
    code: "QOD",
    period: 2,
    periodUnit: FhirPeriodUnit.Day,
    discouraged: "QOD"
  },
  od: {
    code: "QD",
    frequency: 1,
    period: 1,
    periodUnit: FhirPeriodUnit.Day
  },
  ad: {
    period: 2,
    periodUnit: FhirPeriodUnit.Day,
    discouraged: "AD"
  },
  bd: { code: "BID", frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day },
  tds: { code: "TID", frequency: 3, period: 1, periodUnit: FhirPeriodUnit.Day },
  bid: {
    code: "BID",
    frequency: 2,
    period: 1,
    periodUnit: FhirPeriodUnit.Day
  },
  tid: {
    code: "TID",
    frequency: 3,
    period: 1,
    periodUnit: FhirPeriodUnit.Day
  },
  qid: {
    code: "QID",
    frequency: 4,
    period: 1,
    periodUnit: FhirPeriodUnit.Day
  },
  qhs: {
    code: "QHS",
    frequency: 1,
    period: 1,
    periodUnit: FhirPeriodUnit.Day,
    when: [EventTiming["Before Sleep"]]
  },
  q1h: { code: "Q1H", period: 1, periodUnit: FhirPeriodUnit.Hour },
  q2h: { code: "Q2H", period: 2, periodUnit: FhirPeriodUnit.Hour },
  q3h: { code: "Q3H", period: 3, periodUnit: FhirPeriodUnit.Hour },
  q4h: { code: "Q4H", period: 4, periodUnit: FhirPeriodUnit.Hour },
  q6h: { code: "Q6H", period: 6, periodUnit: FhirPeriodUnit.Hour },
  q8h: { code: "Q8H", period: 8, periodUnit: FhirPeriodUnit.Hour },
  q12h: { code: "Q12H", period: 12, periodUnit: FhirPeriodUnit.Hour },
  q24h: { code: "Q24H", period: 24, periodUnit: FhirPeriodUnit.Hour },
  q1d: {
    code: "QD",
    frequency: 1,
    period: 1,
    periodUnit: FhirPeriodUnit.Day
  },
  q2d: { code: "Q2D", period: 2, periodUnit: FhirPeriodUnit.Day },
  q3d: { code: "Q3D", period: 3, periodUnit: FhirPeriodUnit.Day },
  q1wk: { code: "WK", period: 1, periodUnit: FhirPeriodUnit.Week },
  q1w: { code: "WK", period: 1, periodUnit: FhirPeriodUnit.Week },
  q2wk: { code: "Q2WK", period: 2, periodUnit: FhirPeriodUnit.Week },
  q1mo: { code: "MO", period: 1, periodUnit: FhirPeriodUnit.Month },
  q2mo: { code: "Q2MO", period: 2, periodUnit: FhirPeriodUnit.Month },
  wk: { code: "WK", period: 1, periodUnit: FhirPeriodUnit.Week },
  hourly: { code: "Q1H", period: 1, periodUnit: FhirPeriodUnit.Hour },
  weekly: { code: "WK", period: 1, periodUnit: FhirPeriodUnit.Week },
  mo: { code: "MO", period: 1, periodUnit: FhirPeriodUnit.Month },
  monthly: { code: "MO", period: 1, periodUnit: FhirPeriodUnit.Month },
  am: { code: "AM", when: [EventTiming.Morning] },
  pm: { code: "PM", when: [EventTiming.Evening] },
  qam: { code: "QAM", when: [EventTiming.Morning] },
  qpm: { code: "QPM", when: [EventTiming.Evening] },
  bld: {
    code: "BLD",
    when: [EventTiming.Meal],
    discouraged: "BLD"
  },
  "b-l-d": {
    code: "BLD",
    when: [EventTiming.Meal],
    discouraged: "BLD"
  }
};

export const EVENT_TIMING_TOKENS: Record<string, EventTiming> = {
  ac: EventTiming["Before Meal"],
  acm: EventTiming["Before Breakfast"],
  acl: EventTiming["Before Lunch"],
  acd: EventTiming["Before Lunch"],
  acv: EventTiming["Before Dinner"],
  pc: EventTiming["After Meal"],
  pcm: EventTiming["After Breakfast"],
  pcl: EventTiming["After Lunch"],
  pcd: EventTiming["After Lunch"],
  pcv: EventTiming["After Dinner"],
  wm: EventTiming.Meal,
  c: EventTiming.Meal,
  "with meals": EventTiming.Meal,
  "with meal": EventTiming.Meal,
  "with food": EventTiming.Meal,
  cc: EventTiming.Meal,
  "@m": EventTiming.Meal,
  "@meal": EventTiming.Meal,
  "@meals": EventTiming.Meal,
  cm: EventTiming.Breakfast,
  breakfast: EventTiming.Breakfast,
  bfast: EventTiming.Breakfast,
  brkfst: EventTiming.Breakfast,
  meal: EventTiming.Meal,
  meals: EventTiming.Meal,
  food: EventTiming.Meal,
  brk: EventTiming.Breakfast,
  cd: EventTiming.Lunch,
  lunch: EventTiming.Lunch,
  lunchtime: EventTiming.Lunch,
  cv: EventTiming.Dinner,
  dinner: EventTiming.Dinner,
  dinnertime: EventTiming.Dinner,
  supper: EventTiming.Dinner,
  suppertime: EventTiming.Dinner,
  am: EventTiming.Morning,
  morning: EventTiming.Morning,
  morn: EventTiming.Morning,
  noon: EventTiming.Noon,
  midday: EventTiming.Noon,
  "mid-day": EventTiming.Noon,
  afternoon: EventTiming.Afternoon,
  aft: EventTiming.Afternoon,
  pm: EventTiming.Evening,
  qam: EventTiming.Morning,
  qpm: EventTiming.Evening,
  evening: EventTiming.Evening,
  night: EventTiming.Night,
  nightly: EventTiming.Night,
  hs: EventTiming["Before Sleep"],
  bedtime: EventTiming["Before Sleep"],
  bed: EventTiming["Before Sleep"],
  sleep: EventTiming["Before Sleep"],
  wake: EventTiming.Wake,
  waking: EventTiming.Wake,
  stat: EventTiming.Immediate,
  immediate: EventTiming.Immediate,
  immediately: EventTiming.Immediate,
  now: EventTiming.Immediate
};

const MEAL_KEYWORD_ENTRIES: Array<
  [string, { pc: EventTiming; ac: EventTiming }]
> = [];

function registerMealKeywords(
  keys: readonly string[],
  meal: { pc: EventTiming; ac: EventTiming }
) {
  for (const key of keys) {
    MEAL_KEYWORD_ENTRIES.push([key, meal]);
  }
}

registerMealKeywords(
  ["breakfast", "bfast", "brkfst", "brk"],
  {
    pc: EventTiming["After Breakfast"],
    ac: EventTiming["Before Breakfast"]
  }
);

registerMealKeywords(["lunch", "lunchtime"], {
  pc: EventTiming["After Lunch"],
  ac: EventTiming["Before Lunch"]
});

registerMealKeywords(["dinner", "dinnertime", "supper", "suppertime"], {
  pc: EventTiming["After Dinner"],
  ac: EventTiming["Before Dinner"]
});

registerMealKeywords(["meal", "meals", "food"], {
  pc: EventTiming["After Meal"],
  ac: EventTiming["Before Meal"]
});

export const MEAL_KEYWORDS = objectFromEntries(
  MEAL_KEYWORD_ENTRIES
) as Record<string, { pc: EventTiming; ac: EventTiming }>;

export const DISCOURAGED_TOKENS: Record<string, string> = {
  qd: "QD",
  qod: "QOD",
  od: "OD",
  bld: "BLD",
  "b-l-d": "BLD",
  ad: "AD"
};

// Full calendar forms and contextual token aliases share one locale inventory.
// Short Thai aliases remain available to the existing token/context owner only.
export const DAY_OF_WEEK_TOKENS: Record<string, FhirDayOfWeek> = {};
for (const entry of lexicalVocabulary.calendarWeekdayLexemes) {
  for (const token of [...entry.en, ...entry.th, ...entry.thContextual]) {
    DAY_OF_WEEK_TOKENS[token] = entry.day as FhirDayOfWeek;
  }
}

export const WORD_FREQUENCIES: Record<string, { frequency: number; periodUnit: FhirPeriodUnit }> = {
  daily: { frequency: 1, periodUnit: FhirPeriodUnit.Day },
  "once daily": { frequency: 1, periodUnit: FhirPeriodUnit.Day },
  twice: { frequency: 2, periodUnit: FhirPeriodUnit.Day },
  "twice daily": { frequency: 2, periodUnit: FhirPeriodUnit.Day },
  "three times": { frequency: 3, periodUnit: FhirPeriodUnit.Day },
  "three times daily": { frequency: 3, periodUnit: FhirPeriodUnit.Day }
};

export const KNOWN_DOSAGE_FORMS_TO_DOSE: Record<string, string> = {
  "nasal spray, suspension": "nasal spray",
  "implantation chain": "implantation chain",
  capsule: "capsule",
  "capsule, soft": "capsule",
  "oral solution": "solution",
  "oral suspension": "suspension",
  "inhalation powder": "inhalation",
  "nasal spray, solution": "nasal spray",
  "pressurised inhalation, suspension": "inhalation",
  "pressurised inhalation, solution": "inhalation",
  "rectal foam": "rectal foam",
  "sublingual spray, solution": "sublingual spray",
  "inhalation vapour, solution": "inhalation vapour",
  "inhalation powder, pre-dispensed": "inhalation powder",
  "solution for injection": "injection",
  "inhalation solution": "inhalation",
  cream: "cream",
  "cutaneous powder": "cutaneous powder",
  "powder for solution for injection": "powder for solution for injection",
  gel: "gel",
  "granules for oral solution": "granules for oral solution",
  "powder for oral solution": "powder for oral solution",
  "oral paste": "oral paste",
  "cutaneous stick": "cutaneous stick",
  "prolonged-release granules": "prolonged-release granules",
  "oromucosal gel": "oromucosal gel",
  "oral powder": "oral powder",
  ointment: "ointment",
  "cutaneous paste": "cutaneous paste",
  "powder for oral suspension": "powder for oral suspension",
  "vaginal gel": "vaginal gel",
  "nasal drops, powder for solution": "nasal drops, powder for solution",
  "oral gel": "oral gel",
  "eye gel": "eye gel",
  "impregnated dressing": "impregnated dressing",
  "vaginal cream": "vaginal cream",
  "ear powder": "ear powder",
  "cutaneous emulsion": "cutaneous emulsion",
  "cutaneous liquid": "cutaneous liquid",
  "cutaneous solution": "cutaneous solution",
  "effervescent powder": "effervescent powder",
  "bath additive": "bath additive",
  "nasal spray, powder for solution": "nasal spray, powder for solution",
  "powder for cutaneous solution": "powder for cutaneous solution",
  "dental gel": "dental gel",
  "nasal gel": "nasal gel",
  "powder for oral/rectal suspension": "powder for oral/rectal suspension",
  "gingival gel": "gingival gel",
  "powder for solution for infusion": "powder for solution for infusion",
  "gastro-resistant granules": "gastro-resistant granules",
  "eye ointment": "eye ointment",
  "oromucosal spray, solution": "oromucosal spray, solution",
  granules: "granules",
  collodion: "collodion",
  "powder for rectal solution": "powder for rectal solution",
  "eye drops, solution": "eye drops, solution",
  // additional helpers
  "eye drops": "eye drops, solution",
  "eye drop": "eye drops, solution",
  "oromucosal paste": "oromucosal paste",
  "dental paste": "dental paste",
  "solution for peritoneal dialysis": "solution for peritoneal dialysis",
  paste: "paste",
  "effervescent granules": "effervescent granules",
  shampoo: "shampoo",
  "solution for infusion": "solution for infusion",
  syrup: "syrup",
  "oral liquid": "oral liquid",
  "oral drops, solution": "oral drops, solution",
  "emulsion for infusion": "emulsion for infusion",
  "irrigation solution": "irrigation solution",
  "solution for injection/infusion": "solution for injection/infusion",
  "solution for haemodialysis/haemofiltration":
    "solution for haemodialysis/haemofiltration",
  "solution for organ preservation": "solution for organ preservation",
  "gargle/mouthwash": "gargle/mouthwash",
  "concentrate for solution for injection/infusion":
    "concentrate for solution for injection/infusion",
  "concentrate for cutaneous solution": "concentrate for cutaneous solution",
  "cutaneous spray, solution": "cutaneous spray, solution",
  "concentrate for dip solution": "concentrate for dip solution",
  "oral emulsion": "oral emulsion",
  "concentrate for oral solution": "concentrate for oral solution",
  "concentrate for haemodialysis solution":
    "concentrate for haemodialysis solution",
  "suspension for injection": "suspension for injection",
  "powder and solvent for solution for injection":
    "powder and solvent for solution for injection",
  "powder and suspension for suspension for injection":
    "powder and suspension for suspension for injection",
  "powder for suspension for injection": "powder for suspension for injection",
  "transdermal patch": "transdermal patch",
  "powder and solvent for suspension for injection":
    "powder and solvent for suspension for injection",
  "endotracheopulmonary instillation, powder for solution":
    "endotracheopulmonary instillation, powder for solution",
  "intrauterine delivery system": "intrauterine delivery system",
  implant: "implant",
  "powder for solution for injection/infusion":
    "powder for solution for injection/infusion",
  "concentrate for solution for injection":
    "concentrate for solution for injection",
  "eye drops, emulsion": "eye drops, emulsion",
  "concentrate for dispersion for injection":
    "concentrate for dispersion for injection",
  "concentrate for solution for infusion":
    "concentrate for solution for infusion",
  "concentrate and solvent for solution for infusion":
    "concentrate and solvent for solution for infusion",
  "concentrate and solvent for suspension for injection":
    "concentrate and solvent for suspension for injection",
  "gel for injection": "gel for injection",
  "prolonged-release suspension for injection":
    "prolonged-release suspension for injection",
  "rectal solution": "rectal solution",
  "emulsion for injection": "emulsion for injection",
  "oromucosal solution": "oromucosal solution",
  "powder and solvent for solution for infusion":
    "powder and solvent for solution for infusion",
  "emulsion for injection/infusion": "emulsion for injection/infusion",
  "solution for cardioplegia": "solution for cardioplegia",
  "endotracheopulmonary instillation, suspension":
    "endotracheopulmonary instillation, suspension",
  "ear drops, solution": "ear drops, solution",
  "eye drops, suspension": "eye drops, suspension",
  "nasal drops, solution": "nasal drops, solution",
  "suspension and solution for spray": "suspension and solution for spray",
  "solution for sealant": "solution for sealant",
  "inhalation vapour, liquid": "inhalation vapour, liquid",
  "ear drops, suspension": "ear drops, suspension",
  "dental suspension": "dental suspension",
  "nebuliser solution": "nebuliser solution",
  "concentrate for gargle": "concentrate for gargle",
  "ear/eye drops, solution": "ear/eye drops, solution",
  "ear wash, solution": "ear wash, solution",
  "oromucosal drops": "oromucosal drops",
  "powder for syrup": "powder for syrup",
  "cutaneous suspension": "cutaneous suspension",
  "eye lotion": "eye lotion",
  "rectal suspension": "rectal suspension",
  "intestinal gel": "intestinal gel",
  "dental solution": "dental solution",
  "gingival solution": "gingival solution",
  "oral drops, suspension": "oral drops, suspension",
  "eye drops, tablet and solvent for solution":
    "eye drops, tablet and solvent for solution",
  "nebuliser suspension": "nebuliser suspension",
  "dispersion for injection": "dispersion for injection",
  "powder and solvent for oral solution":
    "powder and solvent for oral solution",
  solution: "solution",
  "powder and solvent for oral suspension":
    "powder and solvent for oral suspension",
  "suspension and effervescent granules for oral suspension":
    "suspension and effervescent granules for oral suspension",
  "oral drops, emulsion": "oral drops, emulsion",
  "oral drops, liquid": "oral drops, liquid",
  "oral/rectal suspension": "oral/rectal suspension",
  "intravesical solution": "intravesical solution",
  "granules for oral suspension": "granules for oral suspension",
  "granules for syrup": "granules for syrup",
  tablet: "tablet",
  "film-coated tablet": "film-coated tablet",
  "coated tablet": "coated tablet",
  "chewable tablet": "chewable tablet",
  "capsule, hard": "capsule, hard",
  "gastro-resistant tablet": "gastro-resistant tablet",
  "gastro-resistant granules for oral suspension":
    "gastro-resistant granules for oral suspension",
  "orodispersible tablet": "orodispersible tablet",
  "gastro-resistant capsule, hard": "gastro-resistant capsule, hard",
  "prolonged-release capsule, hard": "prolonged-release capsule, hard",
  "prolonged-release tablet": "prolonged-release tablet",
  suppository: "suppository",
  lozenge: "lozenge",
  "modified-release tablet": "modified-release tablet",
  "dispersible tablet": "dispersible tablet",
  injection: "injection",
  "powder for concentrate for solution for infusion":
    "powder for concentrate for solution for infusion",
  "powder and solvent for solution for injection/infusion":
    "powder and solvent for solution for injection/infusion",
  "powder and solvent for prolonged-release suspension for injection":
    "powder and solvent for prolonged-release suspension for injection",
  "powder and solvent for concentrate for solution for infusion":
    "powder and solvent for concentrate for solution for infusion",
  "sublingual tablet": "sublingual tablet",
  "effervescent tablet": "effervescent tablet",
  "vaginal tablet": "vaginal tablet",
  "inhalation powder, hard capsule": "inhalation powder, hard capsule",
  pessary: "pessary",
  "vaginal capsule, hard": "vaginal capsule, hard",
  pastille: "pastille",
  "medicated chewing-gum": "medicated chewing-gum",
  "vaginal delivery system": "vaginal delivery system",
  "medicated plaster": "medicated plaster",
  "intravitreal implant in applicator": "intravitreal implant in applicator",
  "vaginal capsule, soft": "vaginal capsule, soft",
  "lyophilisate and solvent for solution for injection":
    "lyophilisate and solvent for solution for injection",
  "powder for concentrate for dispersion for infusion":
    "powder for concentrate for dispersion for infusion",
  "powder for suspension for infusion": "powder for suspension for infusion",
  "cutaneous patch": "cutaneous patch",
  "modified-release capsule, hard": "modified-release capsule, hard",
  "oral lyophilisate": "oral lyophilisate",
  "powders for solution for injection": "powders for solution for injection",
  "capsule, hard-capsule, soft-tablet": "capsule, hard-capsule, soft-tablet",
  "capsule, hard-tablet": "capsule, hard-tablet"
};

/**
 * Map of normalized dosage-form labels to their associated SNOMED route code.
 * The keys intentionally mirror KNOWN_DOSAGE_FORMS_TO_DOSE to keep lookups simple.
 */
export const KNOWN_TMT_DOSAGE_FORM_TO_SNOMED_ROUTE: Record<
  string,
  SNOMEDCTRouteCodes
> = {
  "nasal spray, suspension": SNOMEDCTRouteCodes["Nasal route"],
  "implantation chain": SNOMEDCTRouteCodes["Intralesional use"],
  capsule: SNOMEDCTRouteCodes["Oral route"],
  "capsule, soft": SNOMEDCTRouteCodes["Oral route"],
  "oral solution": SNOMEDCTRouteCodes["Oral route"],
  "oral suspension": SNOMEDCTRouteCodes["Oral route"],
  "inhalation powder": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  "nasal spray, solution": SNOMEDCTRouteCodes["Nasal route"],
  "pressurised inhalation, suspension": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  "pressurised inhalation, solution": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  "rectal foam": SNOMEDCTRouteCodes["Per rectum"],
  "sublingual spray, solution": SNOMEDCTRouteCodes["Sublingual route"],
  "inhalation vapour, solution": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  "inhalation powder, pre-dispensed": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  "solution for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "inhalation solution": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  cream: SNOMEDCTRouteCodes["Topical route"],
  "cutaneous powder": SNOMEDCTRouteCodes["Topical route"],
  "powder for solution for injection": SNOMEDCTRouteCodes["Intravenous route"],
  gel: SNOMEDCTRouteCodes["Topical route"],
  "granules for oral solution": SNOMEDCTRouteCodes["Oral route"],
  "powder for oral solution": SNOMEDCTRouteCodes["Oral route"],
  "oral paste": SNOMEDCTRouteCodes["Oromucosal use"],
  "cutaneous stick": SNOMEDCTRouteCodes["Transdermal route"],
  "prolonged-release granules": SNOMEDCTRouteCodes["Oral route"],
  "oromucosal gel": SNOMEDCTRouteCodes["Oromucosal use"],
  "oral powder": SNOMEDCTRouteCodes["Oral route"],
  ointment: SNOMEDCTRouteCodes["Topical route"],
  "cutaneous paste": SNOMEDCTRouteCodes["Topical route"],
  "powder for oral suspension": SNOMEDCTRouteCodes["Oral route"],
  "vaginal gel": SNOMEDCTRouteCodes["Per vagina"],
  "nasal drops, powder for solution": SNOMEDCTRouteCodes["Nasal route"],
  "oral gel": SNOMEDCTRouteCodes["Oromucosal use"],
  "eye gel": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "impregnated dressing": SNOMEDCTRouteCodes["Topical route"],
  "vaginal cream": SNOMEDCTRouteCodes["Per vagina"],
  "ear powder": SNOMEDCTRouteCodes["Otic route"],
  "cutaneous emulsion": SNOMEDCTRouteCodes["Topical route"],
  "cutaneous liquid": SNOMEDCTRouteCodes["Topical route"],
  "cutaneous solution": SNOMEDCTRouteCodes["Cutaneous route (qualifier value)"],
  "effervescent powder": SNOMEDCTRouteCodes["Oral route"],
  "bath additive": SNOMEDCTRouteCodes["Topical route"],
  "nasal spray, powder for solution": SNOMEDCTRouteCodes["Nasal route"],
  "powder for cutaneous solution": SNOMEDCTRouteCodes["Topical route"],
  "dental gel": SNOMEDCTRouteCodes["Gingival use"],
  "nasal gel": SNOMEDCTRouteCodes["Nasal route"],
  "powder for oral/rectal suspension": SNOMEDCTRouteCodes["Oral route"],
  "gingival gel": SNOMEDCTRouteCodes["Gingival use"],
  "powder for solution for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "gastro-resistant granules": SNOMEDCTRouteCodes["Oral route"],
  "eye ointment": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "oromucosal spray, solution": SNOMEDCTRouteCodes["Oropharyngeal route (qualifier value)"],
  granules: SNOMEDCTRouteCodes["Oral route"],
  collodion: SNOMEDCTRouteCodes["Oral route"],
  "powder for rectal solution": SNOMEDCTRouteCodes["Per rectum"],
  "eye drops, solution": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "eye drops": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "eye drop": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "oromucosal paste": SNOMEDCTRouteCodes["Oromucosal use"],
  "dental paste": SNOMEDCTRouteCodes["Dental use"],
  "solution for peritoneal dialysis": SNOMEDCTRouteCodes["Intradialytic route"],
  paste: SNOMEDCTRouteCodes["Topical route"],
  "effervescent granules": SNOMEDCTRouteCodes["Oral route"],
  shampoo: SNOMEDCTRouteCodes["Topical route"],
  "solution for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  syrup: SNOMEDCTRouteCodes["Oral route"],
  "oral liquid": SNOMEDCTRouteCodes["Oral route"],
  "oral drops, solution": SNOMEDCTRouteCodes["Oral route"],
  "emulsion for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "irrigation solution": SNOMEDCTRouteCodes["Topical route"],
  "solution for injection/infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "solution for haemodialysis/haemofiltration": SNOMEDCTRouteCodes["Intradialytic route"],
  "solution for organ preservation": SNOMEDCTRouteCodes["Extracorporeal route (qualifier value)"],
  "gargle/mouthwash": SNOMEDCTRouteCodes["Oromucosal use"],
  "concentrate for solution for injection/infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "concentrate for cutaneous solution": SNOMEDCTRouteCodes["Cutaneous route (qualifier value)"],
  "cutaneous spray, solution": SNOMEDCTRouteCodes["Cutaneous route (qualifier value)"],
  "concentrate for dip solution": SNOMEDCTRouteCodes["Topical route"],
  "oral emulsion": SNOMEDCTRouteCodes["Oral route"],
  "concentrate for oral solution": SNOMEDCTRouteCodes["Oral route"],
  "concentrate for haemodialysis solution": SNOMEDCTRouteCodes["Intradialytic route"],
  "suspension for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "powder and solvent for solution for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "powder and suspension for suspension for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "powder for suspension for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "transdermal patch": SNOMEDCTRouteCodes["Transdermal route"],
  "powder and solvent for suspension for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "endotracheopulmonary instillation, powder for solution": SNOMEDCTRouteCodes["Endotracheopulmonary use"],
  "intrauterine delivery system": SNOMEDCTRouteCodes["Intrauterine route"],
  implant: SNOMEDCTRouteCodes["Intradermal use"],
  "powder for solution for injection/infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "concentrate for solution for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "eye drops, emulsion": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "concentrate for dispersion for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "concentrate for solution for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "concentrate and solvent for solution for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "concentrate and solvent for suspension for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "gel for injection": SNOMEDCTRouteCodes["Intramuscular route"],
  "prolonged-release suspension for injection": SNOMEDCTRouteCodes["Intramuscular route"],
  "rectal solution": SNOMEDCTRouteCodes["Per rectum"],
  "emulsion for injection": SNOMEDCTRouteCodes["Intramuscular route"],
  "oromucosal solution": SNOMEDCTRouteCodes["Oromucosal use"],
  "powder and solvent for solution for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "emulsion for injection/infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "solution for cardioplegia": SNOMEDCTRouteCodes["Intravenous route"],
  "endotracheopulmonary instillation, suspension": SNOMEDCTRouteCodes["Endotracheopulmonary use"],
  "ear drops, solution": SNOMEDCTRouteCodes["Otic route"],
  "ear drops": SNOMEDCTRouteCodes["Otic route"],
  "ear drop": SNOMEDCTRouteCodes["Otic route"],
  "eye drops, suspension": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "nasal drops, solution": SNOMEDCTRouteCodes["Nasal route"],
  "suspension and solution for spray": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  "solution for sealant": SNOMEDCTRouteCodes["Topical route"],
  "inhalation vapour, liquid": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  "ear drops, suspension": SNOMEDCTRouteCodes["Otic route"],
  "dental suspension": SNOMEDCTRouteCodes["Dental use"],
  "nebuliser solution": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  "concentrate for gargle": SNOMEDCTRouteCodes["Oropharyngeal route (qualifier value)"],
  "ear/eye drops, solution": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "ear wash, solution": SNOMEDCTRouteCodes["Otic route"],
  "oromucosal drops": SNOMEDCTRouteCodes["Oromucosal use"],
  "powder for syrup": SNOMEDCTRouteCodes["Oral route"],
  "cutaneous suspension": SNOMEDCTRouteCodes["Cutaneous route (qualifier value)"],
  "eye lotion": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "rectal suspension": SNOMEDCTRouteCodes["Per rectum"],
  "intestinal gel": SNOMEDCTRouteCodes["Intestinal route (qualifier value)"],
  "dental solution": SNOMEDCTRouteCodes["Dental use"],
  "gingival solution": SNOMEDCTRouteCodes["Gingival use"],
  "oral drops, suspension": SNOMEDCTRouteCodes["Oral route"],
  "eye drops, tablet and solvent for solution": SNOMEDCTRouteCodes["Ocular route (qualifier value)"],
  "nebuliser suspension": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  "dispersion for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "powder and solvent for oral solution": SNOMEDCTRouteCodes["Oral route"],
  solution: SNOMEDCTRouteCodes["Oral route"],
  "powder and solvent for oral suspension": SNOMEDCTRouteCodes["Oral route"],
  "suspension and effervescent granules for oral suspension": SNOMEDCTRouteCodes["Oral route"],
  "oral drops, emulsion": SNOMEDCTRouteCodes["Oral route"],
  "oral drops, liquid": SNOMEDCTRouteCodes["Oral route"],
  "oral/rectal suspension": SNOMEDCTRouteCodes["Oral route"],
  "intravesical solution": SNOMEDCTRouteCodes["Intralesional use"],
  "granules for oral suspension": SNOMEDCTRouteCodes["Oral route"],
  "granules for syrup": SNOMEDCTRouteCodes["Oral route"],
  tablet: SNOMEDCTRouteCodes["Oral route"],
  "film-coated tablet": SNOMEDCTRouteCodes["Oral route"],
  "coated tablet": SNOMEDCTRouteCodes["Oral route"],
  "chewable tablet": SNOMEDCTRouteCodes["Oral route"],
  "capsule, hard": SNOMEDCTRouteCodes["Oral route"],
  "gastro-resistant tablet": SNOMEDCTRouteCodes["Oral route"],
  "gastro-resistant granules for oral suspension": SNOMEDCTRouteCodes["Oral route"],
  "orodispersible tablet": SNOMEDCTRouteCodes["Oral route"],
  "gastro-resistant capsule, hard": SNOMEDCTRouteCodes["Oral route"],
  "prolonged-release capsule, hard": SNOMEDCTRouteCodes["Oral route"],
  "prolonged-release tablet": SNOMEDCTRouteCodes["Oral route"],
  suppository: SNOMEDCTRouteCodes["Per rectum"],
  lozenge: SNOMEDCTRouteCodes["Oropharyngeal route (qualifier value)"],
  "modified-release tablet": SNOMEDCTRouteCodes["Oral route"],
  "dispersible tablet": SNOMEDCTRouteCodes["Oral route"],
  injection: SNOMEDCTRouteCodes["Intravenous route"],
  "powder for concentrate for solution for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "powder and solvent for solution for injection/infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "powder and solvent for prolonged-release suspension for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "powder and solvent for concentrate for solution for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "sublingual tablet": SNOMEDCTRouteCodes["Sublingual route"],
  "effervescent tablet": SNOMEDCTRouteCodes["Oral route"],
  "vaginal tablet": SNOMEDCTRouteCodes["Per vagina"],
  "inhalation powder, hard capsule": SNOMEDCTRouteCodes["Respiratory tract route (qualifier value)"],
  pessary: SNOMEDCTRouteCodes["Per vagina"],
  "vaginal capsule, hard": SNOMEDCTRouteCodes["Per vagina"],
  pastille: SNOMEDCTRouteCodes["Oral route"],
  "medicated chewing-gum": SNOMEDCTRouteCodes["Oral route"],
  "vaginal delivery system": SNOMEDCTRouteCodes["Per vagina"],
  "medicated plaster": SNOMEDCTRouteCodes["Transdermal route"],
  "intravitreal implant in applicator": SNOMEDCTRouteCodes["Intravitreal route (qualifier value)"],
  "vaginal capsule, soft": SNOMEDCTRouteCodes["Per vagina"],
  "lyophilisate and solvent for solution for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "powder for concentrate for dispersion for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "powder for suspension for infusion": SNOMEDCTRouteCodes["Intravenous route"],
  "cutaneous patch": SNOMEDCTRouteCodes["Cutaneous route (qualifier value)"],
  "modified-release capsule, hard": SNOMEDCTRouteCodes["Oral route"],
  "oral lyophilisate": SNOMEDCTRouteCodes["Oral route"],
  "powders for solution for injection": SNOMEDCTRouteCodes["Intravenous route"],
  "capsule, hard-capsule, soft-tablet": SNOMEDCTRouteCodes["Oral route"],
  "capsule, hard-tablet": SNOMEDCTRouteCodes["Oral route"]
};

export const DEFAULT_UNIT_BY_NORMALIZED_FORM: Record<string, string> = {
  tab: "tab",
  tabs: "tab",
  tablet: "tab",
  "film-coated tablet": "tab",
  "coated tablet": "tab",
  "chewable tablet": "tab",
  "dispersible tablet": "tab",
  "gastro-resistant tablet": "tab",
  "modified-release tablet": "tab",
  "orodispersible tablet": "tab",
  capsule: "cap",
  caps: "cap",
  "capsule, soft": "cap",
  "capsule, hard": "cap",
  "gastro-resistant capsule, hard": "cap",
  "prolonged-release capsule, hard": "cap",
  "modified-release capsule, hard": "cap",
  "inhalation powder, hard capsule": "cap",
  solution: "mL",
  "oral solution": "mL",
  "solution for injection": "mL",
  "solution for infusion": "mL",
  suspension: "mL",
  "oral suspension": "mL",
  "powder for oral suspension": "mL",
  syrup: "mL",
  "oral liquid": "mL",
  "oral drops, solution": "mL",
  "oral drops, suspension": "mL",
  "oral drops, emulsion": "mL",
  "oral drops, liquid": "mL",
  "oral emulsion": "mL",
  "granules for oral solution": "mL",
  "granules for oral suspension": "mL",
  "nasal spray": "spray",
  "nasal spray, suspension": "spray",
  "nasal spray, solution": "spray",
  "nasal spray, powder for solution": "spray",
  "sublingual spray": "spray",
  "sublingual spray, solution": "spray",
  spray: "spray",
  "cutaneous spray, solution": "spray",
  inhalation: "puff",
  "inhalation powder": "puff",
  "pressurised inhalation, suspension": "puff",
  "pressurised inhalation, solution": "puff",
  "inhalation solution": "puff",
  "inhalation vapour": "puff",
  "inhalation vapour, solution": "puff",
  "inhalation vapour, liquid": "puff",
  "nebuliser solution": "puff",
  "nebuliser suspension": "puff",
  ointment: "g",
  cream: "g",
  gel: "g",
  paste: "g",
  "oral paste": "g",
  suppository: "suppository",
  suppositories: "suppository",
  "rectal foam": "suppository",
  "rectal solution": "suppository",
  "rectal suspension": "suppository",
  patch: "patch",
  "transdermal patch": "patch",
  "cutaneous patch": "patch",
  "medicated plaster": "patch",
  "cutaneous stick": "stick",
  drop: "drop",
  drops: "drop",
  "eye drops, solution": "drop",
  "eye drops, suspension": "drop",
  "ear drops, solution": "drop",
  "ear drops, suspension": "drop",
  "ear/eye drops, solution": "drop",
  lozenge: "lozenge",
  pastille: "lozenge",
  pessary: "pessary",
  injection: "mL",
  implant: "implant",
  "implantation chain": "implant",
  "intrauterine delivery system": "implant",
  "intravitreal implant in applicator": "implant",
  "medicated chewing-gum": "piece"
};

const ROUTE_UNIT_FALLBACK_WHITELIST = new Set([
  "drop",
  "puff",
  "spray",
  "patch",
  "suppository",
  "implant",
  "piece",
  "stick",
  "pessary",
  "lozenge"
]);

export const DEFAULT_UNIT_BY_ROUTE: Partial<Record<RouteCode, string>> = (() => {
  const unitCandidates = new Map<RouteCode, Set<string>>();

  for (const [form, snomed] of objectEntries(KNOWN_TMT_DOSAGE_FORM_TO_SNOMED_ROUTE)) {
    const routeCode = ROUTE_BY_SNOMED[snomed];
    if (!routeCode) {
      continue;
    }
    const unit = DEFAULT_UNIT_BY_NORMALIZED_FORM[form];
    if (!unit) {
      continue;
    }
    let unitsForRoute = unitCandidates.get(routeCode);
    if (!unitsForRoute) {
      unitsForRoute = new Set();
      unitCandidates.set(routeCode, unitsForRoute);
    }
    unitsForRoute.add(unit);
  }

  const resolved: Partial<Record<RouteCode, string>> = {};
  for (const [route, units] of unitCandidates) {
    if (units.size !== 1) {
      continue;
    }
    const [unit] = Array.from(units);
    if (unit && ROUTE_UNIT_FALLBACK_WHITELIST.has(unit)) {
      resolved[route] = unit;
    }
  }

  const ensure = (route: RouteCode, unit: string) => {
    if (ROUTE_UNIT_FALLBACK_WHITELIST.has(unit)) {
      resolved[route] = unit;
    }
  };

  ensure(RouteCode["Ophthalmic route"], "drop");
  ensure(RouteCode["Ocular route (qualifier value)"], "drop");
  ensure(RouteCode["Otic route"], "drop");
  ensure(RouteCode["Respiratory tract route (qualifier value)"], "puff");
  ensure(RouteCode["Transdermal route"], "patch");
  ensure(RouteCode["Per rectum"], "suppository");

  return resolved;
})();

export function normalizePrnReasonKey(value: string): string {
  return normalizeSymptomKey(value);
}

export function normalizeAdditionalInstructionKey(value: string): string {
  return normalizeLoosePhraseKey(value);
}

export type PrnReasonDictionaryEntry = SymptomDictionaryEntry;

export const DEFAULT_PRN_REASON_ENTRIES: PrnReasonDictionaryEntry[] = DEFAULT_SYMPTOM_ENTRIES;

export const DEFAULT_PRN_REASON_DEFINITIONS =
  DEFAULT_SYMPTOM_DEFINITIONS as Record<string, PrnReasonDefinition>;

export function findPrnReasonDefinitionByCoding(
  system: string,
  code: string
): PrnReasonDefinition | undefined {
  return findSymptomDefinitionByCoding(system, code) as PrnReasonDefinition | undefined;
}
