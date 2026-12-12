import type { ParseOptions } from "../types";
import { changeProvider, nativeCallbackFieldsMatch, readProvider } from "../native-callbacks";
import { compileMedicationDateLexicon, type MedicationDateLexicon, type MedicationDateLexicalFeatures } from "../date-interpretation";
import { baseLanguageTag, localizedConfig } from "../localization";
import { inferMedicationLocale } from "../locale-detection";
import { listMedicationInstructionActions } from "../instruction-action-terminology";
import { listMedicationInstructionConcepts } from "../instruction-concept-terminology";
import { getRelationLocaleSuggestionLexemes } from "../relation-terminology";
import { LexToken } from "./token-types";
import lexicalSource from "../hpsg/lexical-classes.json";
import { setMedicationScriptBoundaries } from "./surface-segmenter";
import { applyEnglishLocaleLexicon, englishScriptBoundary } from "./locales/en";
import {
  applyThaiLocaleLexicon,
  listThaiMedicationLocaleLexemes
} from "./locales/th";

export interface MedicationLocaleLexeme {
  surface: string;
  canonical: string;
}

export interface MedicationLexerLocalePack {
  /** A registered script can delimit adjacent words without an ICU segmenter. */
  scriptBoundary?: RegExp;
  locale: string;
  apply(tokens: readonly LexToken[], input: string): LexToken[];
  /** Provider-owned canonical token completion retained by vocabulary replacements. */
  completeTokens?(tokens: readonly LexToken[], input: string): LexToken[];
  listLexemes?(): MedicationLocaleLexeme[];
  /** Raw suffix inventory for this provider's bounded surface lookahead.
   * Its apply/completeTokens owner supplies clockSuffixLength on selected tokens.
   * Omit to inherit; an explicit undefined restores an empty inventory. */
  clockSuffixSequences?: readonly (readonly string[])[];
  /** Canonical support heads that can join an adjacent medication method. */
  joinedMethodAuxiliaries?: readonly string[];
  /** Word boundaries require this pack before advice can select lexical heads. */
  requiresWordSegmentation?: boolean;
  defaultCalendars?: string[];
  /** Declarative lexical slots for the existing structural date grammar.
   * Omitting both date fields retains prior capabilities; explicit undefined clears them. */
  dateLexicon?: MedicationDateLexicon;
  /** Prepared once by registration, never compiled on a parse path. */
  dateLexicalFeatures?: MedicationDateLexicalFeatures;
}

const LOCALE_PACKS = new Map<string, MedicationLexerLocalePack>();
const JOINED_METHOD_LOCALES = new Map<string, Set<string>>();
let localePackRevision = 0;
type NativeLocalePack = Omit<MedicationLexerLocalePack, "apply"> & {
  apply(tokens: readonly LexToken[], input: string, options?: ParseOptions): LexToken[];
};
const NATIVE_PACKS = new Map<string, NativeLocalePack>();
const registeredCallbackLocales = new Set<string>();

export function hasRegisteredMedicationLexerCallbacks(): boolean { return registeredCallbackLocales.size !== 0; }


export function registerMedicationLexerLocalePack(pack: MedicationLexerLocalePack): void {
  changeProvider();
  const locale = baseLanguageTag(pack.locale) ?? pack.locale.toLowerCase();
  const previous = LOCALE_PACKS.get(locale);
  const joinedMethodAuxiliaries = "joinedMethodAuxiliaries" in pack
    ? pack.joinedMethodAuxiliaries : previous?.joinedMethodAuxiliaries;
  // A saved pack can restore absent date fields explicitly; only omission inherits.
  const retainDates = !("dateLexicon" in pack) && !("dateLexicalFeatures" in pack);
  const scriptBoundary = "scriptBoundary" in pack ? pack.scriptBoundary : previous?.scriptBoundary;
  LOCALE_PACKS.set(locale, { ...pack, locale, scriptBoundary,
    completeTokens: pack.completeTokens ?? previous?.completeTokens,
    clockSuffixSequences: "clockSuffixSequences" in pack ? pack.clockSuffixSequences : previous?.clockSuffixSequences,
    joinedMethodAuxiliaries,
    requiresWordSegmentation: pack.requiresWordSegmentation ?? previous?.requiresWordSegmentation,
    defaultCalendars: pack.defaultCalendars ?? previous?.defaultCalendars,
    dateLexicon: pack.dateLexicon ?? (retainDates ? previous?.dateLexicon : undefined),
    dateLexicalFeatures: pack.dateLexicon
      ? compileMedicationDateLexicon(pack.dateLexicon)
      : pack.dateLexicalFeatures ?? (retainDates ? previous?.dateLexicalFeatures : undefined)
  });
  if (scriptBoundary !== previous?.scriptBoundary) setMedicationScriptBoundaries(LOCALE_PACKS.values());
  if (joinedMethodAuxiliaries !== previous?.joinedMethodAuxiliaries) {
    JOINED_METHOD_LOCALES.clear();
    for (const [registeredLocale, registeredPack] of LOCALE_PACKS) {
      for (const lead of registeredPack.joinedMethodAuxiliaries ?? []) {
        let locales = JOINED_METHOD_LOCALES.get(lead);
        if (!locales) {
          locales = new Set();
          JOINED_METHOD_LOCALES.set(lead, locales);
        }
        locales.add(registeredLocale);
      }
    }
  }
  const native = NATIVE_PACKS.get(locale);
  if (native && nativeCallbackFieldsMatch(LOCALE_PACKS.get(locale)!, native)) registeredCallbackLocales.delete(locale);
  else registeredCallbackLocales.add(locale);
  localePackRevision += 1;
}

function registerNativeMedicationLexerLocalePack(pack: MedicationLexerLocalePack): void {
  const locale = baseLanguageTag(pack.locale) ?? pack.locale.toLowerCase();
  NATIVE_PACKS.set(locale, { ...NATIVE_PACKS.get(locale), ...pack, locale });
  registerMedicationLexerLocalePack(pack);
}

export function getJoinedMedicationMethodLocales(lead: string): ReadonlySet<string> | undefined {
  return JOINED_METHOD_LOCALES.get(lead);
}

export function medicationLexerLocalePackRevision(): number {
  return localePackRevision;
}

export function getMedicationLexerLocalePack(locale: string): MedicationLexerLocalePack | undefined {
  if (registeredCallbackLocales.size) readProvider();
  return LOCALE_PACKS.get(baseLanguageTag(locale) ?? locale.toLowerCase());
}

function cloneAndReindex(tokens: readonly LexToken[]): LexToken[] {
  return tokens.map((token, index) => ({ ...token, index }));
}

export function applyLocaleLexicon(
  tokens: readonly LexToken[],
  input: string,
  locale?: string,
  options?: ParseOptions
): LexToken[] {
  const resolvedLocale = baseLanguageTag(locale) ?? inferMedicationLocale(input, "en");
  const pack = getMedicationLexerLocalePack(resolvedLocale) ?? getMedicationLexerLocalePack("en");
  if (!pack) return cloneAndReindex(tokens);
  // Keep external pack callbacks on their existing two-argument contract.
  const native = options?.unitMap && NATIVE_PACKS.get(pack.locale);
  const applied = native && native.apply === pack.apply
    ? native.apply.call(pack, tokens, input, options)
    : pack.apply(tokens, input);
  return pack.completeTokens && pack.completeTokens !== pack.apply
    ? pack.completeTokens(applied, input) : applied;
}

/** Parser-owned locale lexemes for bounded autocomplete/discovery surfaces. */
export function listMedicationLocaleLexemes(locale: string): MedicationLocaleLexeme[] {
  const result: MedicationLocaleLexeme[] = [];
  const seen = new Set<string>();
  const add = (surface: string | undefined, canonical: string | undefined) => {
    const clean = surface?.trim();
    if (!clean || !canonical) return;
    const key = `${clean}\u0000${canonical}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ surface: clean, canonical });
  };

  for (const lexeme of getRelationLocaleSuggestionLexemes(locale)) {
    if (!/\s/u.test(lexeme.surface)) add(lexeme.surface, lexeme.canonical);
  }
  for (const definition of listMedicationInstructionActions()) {
    for (const surface of localizedConfig(definition.localeAliases, locale) ?? []) add(surface, definition.code);
  }
  for (const definition of listMedicationInstructionConcepts()) {
    for (const surface of localizedConfig(definition.localeAliases, locale) ?? []) add(surface, definition.code);
  }
  for (const lexeme of getMedicationLexerLocalePack(locale)?.listLexemes?.() ?? []) {
    add(lexeme.surface, lexeme.canonical);
  }
  return result;
}

registerNativeMedicationLexerLocalePack({
  locale: "en", scriptBoundary: englishScriptBoundary, apply: applyEnglishLocaleLexicon, completeTokens: applyEnglishLocaleLexicon
});

registerNativeMedicationLexerLocalePack({
  locale: "th",
  clockSuffixSequences: lexicalSource.clockSuffixSequences,
  joinedMethodAuxiliaries: ["use"],
  requiresWordSegmentation: true,
  defaultCalendars: ["buddhist", "gregory"],
  apply: applyThaiLocaleLexicon,
  listLexemes: () => listThaiMedicationLocaleLexemes("th")
});
