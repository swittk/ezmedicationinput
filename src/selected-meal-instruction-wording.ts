import { AdviceRelation, type EventTiming } from "./types";
import { joinLocalizedTokens, localizedTimeArgument } from "./locale-realization";
import { registeredInstructionActionLocaleAdapters } from "./instruction-locale-providers";
import { localizeAdviceRelation } from "./relation-terminology";
import { MEAL_TIMING_BY_RELATION } from "./hpsg/lexical-classes";

/** Realize the existing meal lexicon's instruction wording and translations.
 * Typed qualification and offset scope remain with the HPSG construction. */
export function mealInstructionWording(
  events: readonly EventTiming[], sourceText: string
): { text: string; i18n?: Record<string, string> } {
  const i18n: Record<string, string> = {};
  for (const provider of registeredInstructionActionLocaleAdapters()) {
    const locale = provider.locale;
    const descriptions: string[] = [];
    for (const event of events) {
      for (const [relation, values] of MEAL_TIMING_BY_RELATION) {
        for (const [anchor, value] of values) {
          if (value !== event) continue;
          const kind = relation === "before" ? AdviceRelation.Before :
            relation === "after" ? AdviceRelation.After : AdviceRelation.With;
          descriptions.push(joinLocalizedTokens(locale, [
            localizeAdviceRelation(kind, locale), localizedTimeArgument(anchor, locale)
          ]));
        }
      }
    }
    if (descriptions.length) {
      const defaultText = descriptions.join(", ");
      i18n[locale] = provider.mealInstruction?.(events, defaultText) ?? defaultText;
    }
  }
  return { text: i18n.en ?? sourceText, ...(Object.keys(i18n).length ? { i18n } : {}) };
}

