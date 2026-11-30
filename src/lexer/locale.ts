import { compileMedicationDateLexicon, type MedicationDateLexicon, type MedicationDateLexicalFeatures } from "../date-interpretation";
import { baseLanguageTag, localizedConfig } from "../localization";
import { inferMedicationLocale } from "../locale-detection";
import { listMedicationInstructionActions } from "../instruction-action-terminology";
import { listMedicationInstructionConcepts } from "../instruction-concept-terminology";
import { getRelationLocaleSuggestionLexemes } from "../relation-terminology";
import { LexToken } from "./token-types";
import { applyEnglishLocaleLexicon } from "./locales/en";
import {
  applyThaiLocaleLexicon,
  listThaiMedicationLocaleLexemes
} from "./locales/th";

export interface MedicationLocaleLexeme {
  surface: string;
  canonical: string;
}

export interface MedicationLexerLocalePack {
  locale: string;
  apply(tokens: readonly LexToken[], input: string): LexToken[];
  /** Provider-owned canonical token completion retained by vocabulary replacements. */
  completeTokens?(tokens: readonly LexToken[], input: string): LexToken[];
  listLexemes?(): MedicationLocaleLexeme[];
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
let localePackRevision = 0;

export function registerMedicationLexerLocalePack(pack: MedicationLexerLocalePack): void {
  const locale = baseLanguageTag(pack.locale) ?? pack.locale.toLowerCase();
  const previous = LOCALE_PACKS.get(locale);
  // A saved pack can restore absent date fields explicitly; only omission inherits.
  const retainDates = !("dateLexicon" in pack) && !("dateLexicalFeatures" in pack);
  LOCALE_PACKS.set(locale, { ...pack, locale,
    completeTokens: pack.completeTokens ?? previous?.completeTokens,
    requiresWordSegmentation: pack.requiresWordSegmentation ?? previous?.requiresWordSegmentation,
    defaultCalendars: pack.defaultCalendars ?? previous?.defaultCalendars,
    dateLexicon: pack.dateLexicon ?? (retainDates ? previous?.dateLexicon : undefined),
    dateLexicalFeatures: pack.dateLexicon
      ? compileMedicationDateLexicon(pack.dateLexicon)
      : pack.dateLexicalFeatures ?? (retainDates ? previous?.dateLexicalFeatures : undefined)
  });
  localePackRevision += 1;
}

export function medicationLexerLocalePackRevision(): number {
  return localePackRevision;
}

export function getMedicationLexerLocalePack(locale: string): MedicationLexerLocalePack | undefined {
  return LOCALE_PACKS.get(baseLanguageTag(locale) ?? locale.toLowerCase());
}

function cloneAndReindex(tokens: readonly LexToken[]): LexToken[] {
  return tokens.map((token, index) => ({ ...token, index }));
}

export function applyLocaleLexicon(
  tokens: readonly LexToken[],
  input: string,
  locale?: string
): LexToken[] {
  const resolvedLocale = baseLanguageTag(locale) ?? inferMedicationLocale(input, "en");
  const pack = getMedicationLexerLocalePack(resolvedLocale) ?? getMedicationLexerLocalePack("en");
  if (!pack) return cloneAndReindex(tokens);
  const applied = pack.apply(tokens, input);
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

registerMedicationLexerLocalePack({
  locale: "en", apply: applyEnglishLocaleLexicon, completeTokens: applyEnglishLocaleLexicon
});

registerMedicationLexerLocalePack({
  locale: "th",
  requiresWordSegmentation: true,
  defaultCalendars: ["buddhist", "gregory"],
  apply: applyThaiLocaleLexicon,
  listLexemes: () => listThaiMedicationLocaleLexemes("th")
});
