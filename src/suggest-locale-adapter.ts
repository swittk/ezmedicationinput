import { WORKFLOW_ACTION_RELATION_LEADS } from "./hpsg/lexical-classes";
import { baseLanguageTag } from "./localization";
import { RouteCode } from "./types";

export type SuggestLocaleLexemeResolver = (canonical: string, preferred?: string) => string | undefined;

export interface SuggestLocaleUnitRoutePair {
  unit: string;
  route: string;
}

export interface SuggestLocaleAdapter {
  locale: string;
  acceptsSurface(surface: string): boolean;
  directTimeSuggestions?(input: string, limit: number): string[] | undefined;
  directRelationSuggestions?(input: string, events: string[],
    acceptsEvent: (relation: string, event: string) => boolean, limit: number): string[] | undefined;
  actionDisplay?(display: string, custom: boolean): string | undefined;
  allowsAdjacentArgument?(action: string, suffix: string): boolean;
  prnReasonLocale?(input: string): string | undefined;
  unitSuggestionUsesLocaleLexemes: boolean;
  includeEyeAbbreviations: boolean;
  preferRawSiteMapSurfaces: boolean;
  compactRelationSuggestions: boolean;
  routeSuggestionsEnabled: boolean;
  tailLexemeSuggestionsEnabled: boolean;
  matchBodySiteInput(input: string): { lead: string; partial: string } | undefined;
  joinBodySite(lead: string, surface: string): string;
  /** Own PRN recognition and vocabulary selection together. The vocabulary
   * callback is lazy. Select conditional wording only for a proposition
   * slot. Legacy completion hooks receive nominal reasons. */
  completePrn?(input: string, reasons: (locale?: string, conditional?: boolean) => string[], limit: number): string[] | undefined;
  directPrnCompletion(input: string, reasons: string[], limit: number): string[] | undefined;
  buildUnitCandidate(prefix: string, dose: string, surface: string, route: string): string;
  unitSurface(unit: string, lexeme: SuggestLocaleLexemeResolver): string;
  defaultDirections(
    pairs: SuggestLocaleUnitRoutePair[],
    limit: number,
    lexeme: SuggestLocaleLexemeResolver,
    prnReasons: (conditional?: boolean) => string[]
  ): string[];
  trajectoryScheduleSuffixes(routeCode: RouteCode | undefined, lexeme: SuggestLocaleLexemeResolver): string[];
  preferredPrnReasons(topical: boolean): string[];
  appendAffectedArea(base: string, directSiteObject: boolean): string;
  appendPrn(base: string, reason: string): string;
}

const ADAPTERS = new Map<string, SuggestLocaleAdapter>();

export function registerSuggestLocaleAdapter(adapter: SuggestLocaleAdapter): void {
  const locale = baseLanguageTag(adapter.locale) ?? adapter.locale.toLowerCase();
  // A copied stock capability must not bypass a supplied legacy override.
  const stock = adapter.completePrn && [EN_ADAPTER, TH_ADAPTER].find(
    candidate => candidate.completePrn === adapter.completePrn);
  if (stock && (adapter.directPrnCompletion !== stock.directPrnCompletion ||
      adapter.prnReasonLocale !== stock.prnReasonLocale) && !(locale === "th" && stock === TH_ADAPTER))
    adapter = { ...adapter, completePrn: undefined };
  ADAPTERS.set(locale, locale === "en" ? resolveEnglishSuggestAdapter(adapter) : adapter);
}

export function getSuggestLocaleAdapter(locale: string): SuggestLocaleAdapter {
  const key = baseLanguageTag(locale) ?? locale.toLowerCase();
  return ADAPTERS.get(key) ?? ADAPTERS.get("generic")!;
}

/** An unregistered locale shares the English clock fallback. A registered
 * provider owns its absent or declining capability without augmentation. */
export function directLocaleTimeSuggestions(locale: string, input: string, limit: number): string[] | undefined {
  const key = baseLanguageTag(locale) ?? locale.toLowerCase();
  const adapter = ADAPTERS.get(key) ?? ADAPTERS.get("en")!;
  return adapter.directTimeSuggestions?.(input, limit);
}

/** Dispatch provider completion without constructing stock vocabulary for an
 * unrelated input. Stock combined hooks already include their unchanged legacy
 * matcher; a provider's independent legacy override remains a real fallback. */
export function completeLocalePrnSuggestions(
  adapter: SuggestLocaleAdapter, locale: string, input: string,
  reasons: (locale?: string, conditional?: boolean) => string[], limit: number
): string[] | undefined {
  // Unregistered locales retain the English lead capability with the caller's
  // selected vocabulary. Registered providers own even a declining hook.
  if (!ADAPTERS.has(locale)) adapter = ADAPTERS.get("en")!;
  if (adapter.completePrn) {
    // The Thai provider owns its mixed-language fallback. A copied stock hook
    // still honors the caller's legacy vocabulary/recognizer exactly once.
    if (adapter.completePrn === TH_ADAPTER.completePrn &&
        (adapter.directPrnCompletion !== TH_ADAPTER.directPrnCompletion ||
          adapter.prnReasonLocale !== TH_ADAPTER.prnReasonLocale)) {
      const legacy = adapter.directPrnCompletion(input, reasons(adapter.prnReasonLocale?.(input)), limit);
      return legacy?.length ? legacy : adapter.completePrn(input, reasons, limit);
    }
    const result = adapter.completePrn(input, reasons, limit);
    if (result?.length) return result;
    const stock = adapter.completePrn === EN_ADAPTER.completePrn ? EN_ADAPTER
      : adapter.completePrn === TH_ADAPTER.completePrn ? TH_ADAPTER : undefined;
    if (stock && adapter.directPrnCompletion === stock.directPrnCompletion &&
        adapter.prnReasonLocale === stock.prnReasonLocale) return result;
  }
  return adapter.directPrnCompletion(input, reasons(adapter.prnReasonLocale?.(input)), limit);
}

const ASCII_ONLY = /^[\u0000-\u007F]*$/u;
const THAI_SCRIPT = /[\u0E00-\u0E7F]/u;

const GENERIC_ADAPTER: SuggestLocaleAdapter = {
  locale: "generic",
  acceptsSurface: () => true,
  unitSuggestionUsesLocaleLexemes: true,
  includeEyeAbbreviations: false,
  preferRawSiteMapSurfaces: false,
  compactRelationSuggestions: false,
  routeSuggestionsEnabled: false,
  tailLexemeSuggestionsEnabled: false,
  matchBodySiteInput: () => undefined,
  joinBodySite: (lead, surface) => `${lead} ${surface}`.trim(),
  directPrnCompletion: () => undefined,
  buildUnitCandidate: (prefix, dose, surface) => `${prefix}${dose} ${surface}`,
  unitSurface: (unit, lexeme) => lexeme(unit) ?? unit,
  defaultDirections: () => [],
  trajectoryScheduleSuffixes: () => [],
  preferredPrnReasons: () => [],
  appendAffectedArea: (base) => base,
  appendPrn: (base) => base
};

function directTimeSuggestions(input: string, limit: number, locale = "en"): string[] | undefined {
  const normalized = input.trim().replace(/\s+/gu, " ");
  const match = normalized.match(locale === "th"
    ? /^(.*?)(เวลา|\bat|@)\s*(\d{1,2})(?::(\d{0,2}))?$/iu
    : /^(.*?)(\bat|@)\s*(\d{1,2})(?::(\d{0,2}))?$/i);
  if (!match) return undefined;
  const leading = (match[1] ?? "").trim().replace(/\s+/gu, " ");
  const rawHour = match[3];
  const hour = Number.parseInt(rawHour, 10);
  const unqualifiedHour = rawHour.length === 1 || rawHour[0] !== "0";
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) return [];
  const rawMinute = match[4];
  const minute = rawMinute === undefined || rawMinute === ""
    ? "00"
    : rawMinute.length === 1
      ? `${rawMinute}0`
      : rawMinute;
  if (Number.parseInt(minute, 10) > 59) return [];
  const lead = leading ? `${leading} ` : "";
  // A complete clock already has a 24-hour reading. Keep it first while
  // retaining the existing alternative; an unfinished hour stays ambiguous.
  const meridianHours = unqualifiedHour && hour >= 1 && hour <= 12
    ? rawMinute?.length === 2 ? [hour, (hour + 12) % 24] : [hour % 12, hour % 12 + 12]
    : undefined;
  if (locale === "th" && (match[2] === "เวลา" || match[2] === "@")) {
    const hours = match[2] === "@" && meridianHours ? meridianHours : [hour];
    return hours.slice(0, limit).map(value => `${lead}เวลา ${value < 10 ? `0${value}` : String(value)}:${minute}`);
  }
  if (meridianHours) {
    return meridianHours.slice(0, limit).map(value =>
      lead + "at " + (value % 12 || 12) + ":" + minute + (value < 12 ? " am" : " pm"));
  }
  return [`${lead}at ${hour < 10 ? `0${hour}` : String(hour)}:${minute}`].slice(0, limit);
}

const ENGLISH_RELATION_SURFACES:string[]=[];
const ENGLISH_RELATION_MEMBERSHIP=new Set<string>();
for(const surface of WORKFLOW_ACTION_RELATION_LEADS)if(surface.length>2){
  ENGLISH_RELATION_SURFACES.push(surface);ENGLISH_RELATION_MEMBERSHIP.add(surface);
}

function directEnglishRelationSuggestions(
  input: string,
  events: string[],
  relationAcceptsEventSurface: (relation: string, event: string) => boolean,
  limit: number,
): string[] | undefined {
  const normalized = input.trim().replace(/\s+/gu, " ");
  const words = normalized.split(" ");
  if (!words.length) return undefined;
  const relations = ENGLISH_RELATION_SURFACES;
  const suggestions: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string) => {
    const key = candidate.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    suggestions.push(candidate);
  };

  if (words.length >= 2 && ENGLISH_RELATION_MEMBERSHIP.has(words[words.length - 2].toLowerCase())) {
    const relation = words[words.length - 2].toLowerCase();
    const partial = words[words.length - 1].toLowerCase();
    const base = words.slice(0, -2).join(" ");
    for (const event of events) {
      if (!event.toLowerCase().startsWith(partial) || !relationAcceptsEventSurface(relation, event)) continue;
      add(`${base} ${relation} ${event}`.trim());
      if (suggestions.length >= limit) return suggestions;
    }
    return suggestions.length ? suggestions : undefined;
  }

  const partialRelation = words[words.length - 1].toLowerCase();
  if (partialRelation.length < 3) return undefined;
  const base = words.slice(0, -1).join(" ");
  for (const relation of relations) {
    if (!relation.startsWith(partialRelation)) continue;
    for (const event of events) {
      if (!relationAcceptsEventSurface(relation, event)) continue;
      add(`${base} ${relation} ${event}`.trim());
      if (suggestions.length >= limit) return suggestions;
    }
  }
  return suggestions.length ? suggestions : undefined;
}

function englishPrnLead(input: string) {
  return input.match(/^(.*?\b(?:prn|as needed(?: for)?))(?:\s+([^\s]+))?$/i);
}
function completeEnglishPrn(match: RegExpMatchArray, reasons: string[], limit: number): string[] | undefined {
  const partial = (match[2] ?? "").toLowerCase();
  const matches = reasons.filter(reason => reason.startsWith(partial));
  return matches.length ? matches.slice(0, limit).map(reason => `${match[1]} ${reason}`) : undefined;
}

const EN_ADAPTER: SuggestLocaleAdapter = {
  ...GENERIC_ADAPTER,
  locale: "en",
  directTimeSuggestions,
  directRelationSuggestions: directEnglishRelationSuggestions,
  prnReasonLocale: (input) => englishPrnLead(input) ? "en" : undefined,
  matchBodySiteInput(input) {
    const match = input.match(/^(.*?(?:\binto\b|\bto\b|\bat\b|\bon\b|\bin\b))\s*(.*)$/iu);
    return match ? { lead: match[1].trim(), partial: (match[2] ?? "").trim() } : undefined;
  },
  completePrn(input, reasons, limit) {
    const match = englishPrnLead(input);
    return match ? completeEnglishPrn(match, reasons(), limit) : undefined;
  },
  directPrnCompletion(input, reasons, limit) {
    const match = englishPrnLead(input);
    return match ? completeEnglishPrn(match, reasons, limit) : undefined;
  },
  actionDisplay: (display, custom) => custom ? display : display.toLowerCase(),
  acceptsSurface: (surface) => ASCII_ONLY.test(surface),
  unitSuggestionUsesLocaleLexemes: false,
  includeEyeAbbreviations: true,
  routeSuggestionsEnabled: true,
  joinBodySite: (lead, surface) => `${lead} ${surface}`.trim(),
  buildUnitCandidate: (prefix, dose, surface, route) => `${prefix}${dose} ${surface} ${route} qd`,
  unitSurface: (unit) => unit,
  defaultDirections(pairs, limit) {
    const suggestions: string[] = [];
    const seen = new Set<string>();
    for (const pair of pairs.slice(0, 4)) {
      for (const dose of ["1", "2"]) {
        for (const code of ["qd", "bid", "tid", "qid"]) {
          const candidate = `${dose} ${pair.unit} ${pair.route} ${code}`;
          const key = candidate.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          suggestions.push(candidate);
          if (suggestions.length >= limit) return suggestions;
        }
      }
    }
    return suggestions;
  },
  trajectoryScheduleSuffixes(routeCode) {
    const all = ["once daily", "twice daily", "before meals", "after meals", "at bedtime"];
    return routeCode !== RouteCode["Oral route"] ? [all[0], all[1], all[4]] : all;
  },
  preferredPrnReasons: (topical) => topical ? ["itching", "itch"] : ["pain"],
  appendAffectedArea: (base, directSiteObject) => `${base}${directSiteObject ? "" : " to"} affected area`,
  appendPrn: (base, reason) => `${base} as needed for ${reason}`
};

/** Resolve legacy English completion against the fixed English defaults.
 * The registered capability owns its complete behavior when reused elsewhere. */
function resolveEnglishSuggestAdapter(adapter: SuggestLocaleAdapter): SuggestLocaleAdapter {
  const resolved: SuggestLocaleAdapter = {
    ...adapter,
    directTimeSuggestions: adapter.directTimeSuggestions ?? EN_ADAPTER.directTimeSuggestions,
    directRelationSuggestions: adapter.directRelationSuggestions ?? EN_ADAPTER.directRelationSuggestions,
    actionDisplay: adapter.actionDisplay ?? EN_ADAPTER.actionDisplay
  };
  const complete = adapter.directPrnCompletion;
  if (complete !== EN_ADAPTER.directPrnCompletion) {
    resolved.directPrnCompletion = (input, reasons, limit) => {
      const result = complete(input, reasons, limit);
      return result?.length ? result : EN_ADAPTER.directPrnCompletion(input, reasons, limit);
    };
  }
  return resolved;
}

/** Choose the final unfinished PRN lead before choosing its vocabulary. */
function activeThaiPrnMarker(input: string, english = englishPrnLead(input)): number {
  if (english) {
    // Its whole unfinished reason belongs to this lead. A Thai lead may
    // begin at the following reason boundary, never inside that fragment.
    const tail = english[2];
    return tail?.startsWith("เมื่อ") ? input.length - tail.length : -1;
  }
  return input.lastIndexOf("เมื่อ");
}

function completeThaiPrnFragment(input: string, markerIndex: number, reasons: string[], limit: number): string[] | undefined {
  const marker = "เมื่อ";
  const symptomLeadText = "มีอาการ";
  const before = input.slice(0, markerIndex + marker.length);
  let tail = input.slice(markerIndex + marker.length);
  let symptomLead = "";
  if (tail.startsWith(symptomLeadText)) {
    symptomLead = symptomLeadText;
    tail = tail.slice(symptomLeadText.length);
  }
  const partial = tail.toLowerCase();
  const suggestions: string[] = [];
  const seen = new Set<string>();
  for (const reason of reasons) {
    let surface = reason;
    if (symptomLead && surface.startsWith(symptomLead)) surface = surface.slice(symptomLead.length);
    if (partial && !surface.toLowerCase().startsWith(partial)) continue;
    const candidate = `${before}${symptomLead}${surface}`;
    const key = candidate.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push(candidate);
    if (suggestions.length >= limit) break;
  }
  return suggestions.length ? suggestions : undefined;
}

function completeThaiPrn(input: string, markerIndex: number, vocabulary: (index: number) => string[], limit: number): string[] | undefined {
  // A registered compound reason can itself contain the lead surface. Prefer
  // the complete matched fragment before interpreting an internal occurrence.
  const marker = "เมื่อ";
  for (let index = input.indexOf(marker); index >= 0 && index <= markerIndex;
      index = input.indexOf(marker, index + marker.length)) {
    const completed = completeThaiPrnFragment(input, index, vocabulary(index), limit);
    if (completed?.length) return completed;
  }
  return undefined;
}

function completeThaiOrEnglishPrn(
  input: string, reasons: (locale?: string, conditional?: boolean) => string[], limit: number
): string[] | undefined {
  const english = englishPrnLead(input);
  const markerIndex = activeThaiPrnMarker(input, english);
  // A complete symptom predicate requests its noun. A bare condition
  // lead and a Thai fragment after PRN can still need the predicate.
  let nominal: string[] | undefined, conditional: string[] | undefined;
  const predicates = () => conditional ??= reasons("th", true);
  const thaiVocabulary = (index: number) => {
    if (index < 0 || !input.startsWith("เมื่อมีอาการ", index)) return predicates();
    if (nominal) return nominal;
    // The conditional vocabulary already ranks each caller's predicate
    // and noun before stock terms. Keep that order when filling a noun slot.
    const nouns = new Set(reasons("th"));
    const seen = new Set<string>();
    return nominal = predicates().map(label => {
      const noun = label.startsWith("มี") && nouns.has(label.slice("มี".length)) ? label.slice("มี".length) : label;
      return noun.startsWith("อาการ") && nouns.has(noun.slice("อาการ".length)) ? noun.slice("อาการ".length) : noun;
    }).filter(label => {
      if (!label.startsWith("มีอาการ") && !nouns.has(label) || seen.has(label)) return false;
      seen.add(label);
      return true;
    });
  };
  if (english) {
    const locale = english[2] ? THAI_SCRIPT.test(english[2]) ? "th" : "en" : undefined;
    const vocabulary = locale === "th" && !/\bfor$/i.test(english[1])
      ? thaiVocabulary(markerIndex) : reasons(locale);
    const completed = completeEnglishPrn(english, vocabulary, limit);
    if (completed?.length) return completed;
  }
  // An English "for" slot takes a noun; a second condition lead cannot fill it.
  return markerIndex < 0 || english && /\bfor$/i.test(english[1]) ? undefined :
    completeThaiPrn(input, markerIndex, thaiVocabulary, limit);
}

const TH_ADAPTER: SuggestLocaleAdapter = {
  ...GENERIC_ADAPTER,
  locale: "th",
  directTimeSuggestions: (input, limit) => directTimeSuggestions(input, limit, "th"),
  acceptsSurface: (surface) => THAI_SCRIPT.test(surface),
  allowsAdjacentArgument: (action) => THAI_SCRIPT.test(action),
  prnReasonLocale(input) {
    if (activeThaiPrnMarker(input) >= 0) return "th";
    const english = englishPrnLead(input);
    // An unfinished reason supplies no language evidence beyond the selected locale.
    if (!english?.[2]) return undefined;
    return THAI_SCRIPT.test(english[2]) ? "th" : "en";
  },
  unitSuggestionUsesLocaleLexemes: true,
  preferRawSiteMapSurfaces: true,
  compactRelationSuggestions: true,
  tailLexemeSuggestionsEnabled: true,
  matchBodySiteInput(input) {
    const match = input.match(/^(.*?(?:ที่|บริเวณ))\s*(.*)$/u);
    if (match) return { lead: match[1].trim(), partial: (match[2] ?? "").trim() };
    return EN_ADAPTER.matchBodySiteInput(input);
  },
  joinBodySite: (lead, surface) => THAI_SCRIPT.test(lead.slice(-1))
    ? `${lead}${surface}` : EN_ADAPTER.joinBodySite(lead, surface),
  completePrn: completeThaiOrEnglishPrn,
  directPrnCompletion(input, reasons, limit) {
    return completeThaiOrEnglishPrn(input.trim().replace(/\s+/gu, " "), () => reasons, limit);
  },
  buildUnitCandidate: (prefix, dose, surface) => `${prefix}${dose} ${surface}`,
  unitSurface: (unit, lexeme) => lexeme(unit) ?? unit,
  defaultDirections(pairs, limit, lexeme, prnReasons) {
    const unit = pairs[0]?.unit ?? "tab";
    const take = lexeme("take", "รับประทาน") ?? "รับประทาน";
    const unitSurface = lexeme(unit) ?? unit;
    const onceDaily = lexeme("daily", "วันละครั้ง") ?? "วันละครั้ง";
    const daily = lexeme("daily", "วันละ") ?? "วันละ";
    const times = lexeme("times", "ครั้ง") ?? "ครั้ง";
    const firstReason = prnReasons(true)[0];
    return [
      `${take} 1 ${unitSurface} ${onceDaily}`,
      `${take} 1 ${unitSurface} ${daily} 2 ${times}`,
      firstReason ? `${take} 1 ${unitSurface} เมื่อ${firstReason}` : undefined
    ].filter((value): value is string => Boolean(value)).slice(0, limit);
  },
  trajectoryScheduleSuffixes(routeCode, lexeme) {
    const onceDaily = lexeme("daily", "วันละครั้ง") ?? "วันละครั้ง";
    const daily = lexeme("daily", "วันละ") ?? "วันละ";
    const times = lexeme("times", "ครั้ง") ?? "ครั้ง";
    const before = lexeme("before", "ก่อน") ?? "ก่อน";
    const after = lexeme("after", "หลัง") ?? "หลัง";
    const meal = lexeme("meal", "อาหาร") ?? "อาหาร";
    const sleep = lexeme("sleep", "นอน") ?? "นอน";
    const all = [onceDaily, `${daily} 2 ${times}`, `${before}${meal}`, `${after}${meal}`, `${before}${sleep}`];
    return routeCode !== RouteCode["Oral route"] ? [all[0], all[1], all[4]] : all;
  },
  preferredPrnReasons: (topical) => topical ? ["คัน"] : ["ปวด"],
  appendAffectedArea: (base) => `${base}บริเวณที่มีอาการ`,
  appendPrn(base, reason) {
    const symptom = reason.startsWith("มีอาการ") ? reason : `มีอาการ${reason}`;
    return `${base}เมื่อ${symptom}`;
  }
};

registerSuggestLocaleAdapter(GENERIC_ADAPTER);
registerSuggestLocaleAdapter(EN_ADAPTER);
registerSuggestLocaleAdapter(TH_ADAPTER);
