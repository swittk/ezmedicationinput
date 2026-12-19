import { withMedicationSourceI18n } from "./locale-detection";
import type { HpsgSiteCoordinationWording } from "./hpsg/signature";
import { ACTION_COORDINATION_CONNECTOR_I18N } from "./hpsg/lexical-classes";
import { composeNominalLabels } from "./hpsg/nominal-coordination";
import type { AdviceArgument, AdviceFrame } from "./types";
import { preserveSelectedActionOrigin } from "./action-origin";
import { realizeBodySiteRestriction, type BodySiteObjectWording } from "./body-site-grammar";
import { getInstructionActionLocaleAdapter, registeredInstructionActionLocaleAdapters } from "./instruction-locale-providers";
import { composeLocalizedRecords, localizedValue } from "./localization";
import { joinLocalizedTokens } from "./locale-realization";
import { argumentPresentation, type PresentationArgument } from "./hpsg/argument-presentation";

function englishSiteObject(parts: BodySiteObjectWording): string {
  let english = "";
  for (const part of parts) {
    const word = typeof part === "string" ? part : "kind" in part
      ? getInstructionActionLocaleAdapter("en").bodySiteObject!(part.features)
      : realizeBodySiteRestriction(part, "en") ?? part.sourceText;
    english = english ? english + " " + word : word;
  }
  return english;
}

/** The selected publication uses one label per actual argument per result. */
export function selectedArgumentPresenter() {
  let lowered: WeakMap<AdviceArgument, AdviceArgument> | undefined;
  function argument(value: PresentationArgument): AdviceArgument {
    const site = value[argumentPresentation];
    if (!site) return value;
    const previous = lowered?.get(value);
    if (previous) return previous;
    const { [argumentPresentation]: _presentation, ...rest } = value;
    let result: AdviceArgument;
    if (site.kind === "coordinated-nominal") {
      const daughters = [];
      for (const daughter of site.daughters)
        daughters.push({ argument: argument(daughter.argument), connector: daughter.connector });
      const i18n = composeNominalLabels(daughters);
      result = { ...rest, normalized: i18n?.en ?? value.text.toLowerCase(), i18n };
    } else if (site.kind === "object-determiner") {
      const labels = site.base ? argument(site.base).i18n : site.labels;
      const i18n = composeLocalizedRecords([labels], ([head], locale) =>
        getInstructionActionLocaleAdapter(locale).realizeObjectDeterminer?.(head, site.determiner)) ?? {};
      if (site.source) i18n[site.source.locale] = site.source.text;
      result = { ...rest, ...(site.normalize ? { normalized: i18n.en ?? value.text } : {}), i18n };
    } else if (site.kind === "material-qualifier") {
      const i18n = composeLocalizedRecords([site.noun, site.modifier], ([noun, modifier], locale) =>
        getInstructionActionLocaleAdapter(locale).materialQualifier?.compose(noun, modifier)) ?? {};
      i18n[site.sourceLocale] = site.source;
      result = { ...rest, normalized: i18n.en ?? site.source, i18n };
    } else if (site.kind === "condition-resolution") {
      const i18n = composeLocalizedRecords([site.labels], ([head], locale) => {
        const provider = getInstructionActionLocaleAdapter(locale);
        return locale === site.sourceLocale && site.sourceWording !== undefined
          ? provider.renderConditionResolution?.(head, site.sourceWording)
          : provider.renderConditionResolution?.(head);
      });
      result = { ...rest, i18n };
    } else if (site.kind === "incorporated-site") {
      const labels = { ...site.baseI18n };
      if (site.englishObjectWording) labels.en = englishSiteObject(site.englishObjectWording);
      for (const locale of Object.keys(labels)) {
        const adapter = getInstructionActionLocaleAdapter(locale);
        const label = labels[locale];
        if (adapter.locale === locale && label && adapter.matchedSiteObject)
          labels[locale] = adapter.matchedSiteObject(value.text, label);
      }
      result = { ...rest, i18n: withMedicationSourceI18n(value.text, labels) };
    } else if (site.kind === "english-object") {
      result = { ...rest, i18n: { ...value.i18n, en: englishSiteObject(site.parts) } };
    } else {
      const labels: Record<string, string> = {};
      const selectedBase = argument(site.base);
      for (const adapter of registeredInstructionActionLocaleAdapters()) {
        const locale = adapter.locale;
        const relative = realizeBodySiteRestriction(site.restriction, locale);
        const base = localizedValue(selectedBase.i18n, locale) ?? (locale === site.sourceLocale ? selectedBase.text : undefined);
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
  return { argument, frame, frames };
}


/** Fold only a selected Site coordination. Native combinations carry the
 * connective and actual nominal owners, never speculative display labels. */
export function selectedSiteCoordinationLabels(wording: HpsgSiteCoordinationWording): Record<string, string> | undefined {
  if (wording.kind !== "coordination") return wording.i18n;
  const values = new Map<HpsgSiteCoordinationWording, Record<string, string> | undefined>();
  const stack: Array<Extract<HpsgSiteCoordinationWording, { kind: "coordination" }>> = [wording];
  const operand = (node: HpsgSiteCoordinationWording, connector: Record<string, string>): Record<string, string> | undefined => {
    if (node.kind === "coordination") return values.get(node);
    const display: Record<string, string> = node.grouped ? { ...node.i18n } : { en: node.text ?? "", ...node.i18n };
    for (const locale of Object.keys(connector)) {
      if (!display[locale] && !node.grouped) display[locale] = node.text ?? "";
      for (const restriction of node.restrictions ?? []) {
        const local = restriction.predicate.lemma && node.canRenderRestriction
          ? realizeBodySiteRestriction(restriction, locale) : undefined;
        if (!local) { delete display[locale]; break; }
        display[locale] = joinLocalizedTokens(locale, [display[locale], local]);
      }
    }
    return display;
  };
  while (stack.length) {
    const node = stack[stack.length - 1];
    if (node.left.kind === "coordination" && !values.has(node.left)) { stack.push(node.left); continue; }
    if (node.right.kind === "coordination" && !values.has(node.right)) { stack.push(node.right); continue; }
    const connector = { en: node.connector, ...ACTION_COORDINATION_CONNECTOR_I18N[node.connector] };
    values.set(node, composeLocalizedRecords([operand(node.left, connector), connector, operand(node.right, connector)],
      (members, locale) => joinLocalizedTokens(locale, members)));
    stack.pop();
  }
  return values.get(wording);
}
