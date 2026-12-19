import { applyBodySiteNominalModifiersEnglish } from "./body-site-nominal";
import { registeredInstructionActionLocaleAdapters } from "./instruction-locale-providers";
import { localizedValue } from "./localization";

type Labels = Record<string, string>;
export interface AttributiveSiteHead {
  head: Labels;
  modifierCount: number;
}

/** Recognized site heads/qualifiers, not formatted candidate labels. */
export interface NominalSiteWording {
  canonical: string;
  source: string;
  /** Lexical abbreviations retain the selected head in locales without a modifier renderer. */
  includeHeadLabels?: true;
  attributive?: { heads: readonly AttributiveSiteHead[]; modifiers: readonly Labels[] };
  focus?: { head: Labels; canonical: string; modifiers: readonly string[]; preserveOrder: boolean };
}

export function selectedNominalSiteLabels(wording: NominalSiteWording): Labels | undefined {
  let result: Labels | undefined;
  for (const adapter of registeredInstructionActionLocaleAdapters()) {
    const locale = adapter.locale;
    if (adapter.composeAttributiveSite && wording.attributive) {
      const qualifiers: string[] = [];
      for (const analysis of wording.attributive.heads) {
        const head = localizedValue(analysis.head, locale);
        if (!head) continue;
        while (qualifiers.length < analysis.modifierCount) {
          const word = localizedValue(wording.attributive.modifiers[qualifiers.length], locale);
          if (!word) break;
          qualifiers.push(word);
        }
        // Heads are ordered by prefix length, so a missing modifier
        // cannot become localizable by extending that same prefix.
        if (qualifiers.length < analysis.modifierCount) break;
        (result ??= {})[locale] = adapter.composeAttributiveSite(head, qualifiers, wording.canonical);
        break;
      }
    }
    const focus = wording.focus;
    if (result?.[locale] !== undefined || !focus || !adapter.bodySiteNominalModifiers) continue;
    const head = localizedValue(focus.head, locale);
    if (!head) continue;
    (result ??= {})[locale] = locale === "en" && head === focus.canonical && focus.preserveOrder &&
      adapter.bodySiteNominalModifiers === applyBodySiteNominalModifiersEnglish
      ? wording.source.replace(/\s+,/gu, ",") : adapter.bodySiteNominalModifiers(head, focus.modifiers);
  }
  return result;
}
