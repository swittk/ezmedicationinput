import { composeNominalLabels } from "./hpsg/nominal-coordination";
import type { AdviceArgument, AdviceFrame } from "./types";
import { preserveSelectedActionOrigin } from "./action-origin";
import { realizeBodySiteRestriction } from "./body-site-grammar";
import { registeredInstructionActionLocaleAdapters } from "./instruction-locale-providers";
import { localizedValue } from "./localization";
import { joinLocalizedTokens } from "./locale-realization";
import { siteArgumentPresentation, type SitePresentationArgument } from "./hpsg/site-argument-presentation";

/** The selected publication uses one label per actual argument per result. */
export function selectedSiteArgumentPresenter() {
  let lowered: WeakMap<AdviceArgument, AdviceArgument> | undefined;
  function argument(value: SitePresentationArgument): AdviceArgument {
    const site = value[siteArgumentPresentation];
    if (!site) return value;
    const previous = lowered?.get(value);
    if (previous) return previous;
    const { [siteArgumentPresentation]: _presentation, ...rest } = value;
    let result: AdviceArgument;
    if (site.kind === "coordinated-nominal") {
      const daughters = [];
      for (const daughter of site.daughters)
        daughters.push({ argument: argument(daughter.argument), connector: daughter.connector });
      const i18n = composeNominalLabels(daughters);
      result = { ...rest, normalized: i18n?.en ?? value.text.toLowerCase(), i18n };
    } else if (site.kind === "english-object") {
      let english = "";
      for (const part of site.parts) {
        const word = typeof part === "string" ? part : realizeBodySiteRestriction(part, "en") ?? part.sourceText;
        english = english ? english + " " + word : word;
      }
      result = { ...rest, i18n: { ...value.i18n, en: english } };
    } else {
      const labels: Record<string, string> = {};
      for (const adapter of registeredInstructionActionLocaleAdapters()) {
        const locale = adapter.locale;
        const relative = realizeBodySiteRestriction(site.restriction, locale);
        const base = localizedValue(site.baseI18n, locale) ?? (locale === site.sourceLocale ? site.baseText : undefined);
        if (relative && base) labels[locale] = joinLocalizedTokens(locale, [base, relative]);
      }
      result = { ...rest, normalized: labels.en ?? value.text, i18n: labels };
    }
    (lowered ??= new WeakMap()).set(value, result);
    return result;
  }
  function frame(value: AdviceFrame): AdviceFrame {
    let args: AdviceArgument[] | undefined;
    for (let i = 0; i < value.args.length; i++) {
      const original = value.args[i], next = argument(original);
      if (next !== original && !args) args = value.args.slice(0, i);
      if (args) args.push(next);
    }
    return args ? preserveSelectedActionOrigin(value, { ...value, args }) : value;
  }
  function frames(values: AdviceFrame[]): AdviceFrame[] {
    let rendered: AdviceFrame[] | undefined;
    for (let i = 0; i < values.length; i++) {
      const original = values[i], next = frame(original);
      if (next !== original && !rendered) rendered = values.slice(0, i);
      if (rendered) rendered.push(next);
    }
    return rendered ?? values;
  }
  return { argument, frames };
}
