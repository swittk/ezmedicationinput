import { getBodySiteRelationDefinition, localizeAdviceRelation, relationHasSemanticClass, resolveActionRelationSurface } from "./relation-terminology";
import { selectedSpatialRelation, type NativeSpatialRelation } from "./body-site-spatial-wording";
import { selectedNominalSiteLabels, type NominalSiteWording } from "./body-site-nominal-wording";
import { withMedicationSourceI18n } from "./locale-detection";
import type { HpsgSiteCoordinationWording } from "./hpsg/signature";
import { ACTION_COORDINATION_CONNECTOR_I18N } from "./hpsg/lexical-classes";
import { composeNominalLabels } from "./hpsg/nominal-coordination";
import type { AdviceArgument, AdviceFrame, CanonicalInstructionCondition } from "./types";
import { preserveSelectedActionOrigin } from "./action-origin";
import { realizeBodySiteRestriction, type BodySiteObjectWording } from "./body-site-grammar";
import { getInstructionActionLocaleAdapter, registeredInstructionActionLocaleAdapters } from "./instruction-locale-providers";
import { composeLocalizedRecords, localizedConfig, localizedValue } from "./localization";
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

/** A selected spatial phrase is worded only for publication, whether it is
 * an Action argument or an operand of a coordinated administration Site. */
export function spatialNominalLabels(source: NativeSpatialRelation, headLabels?: Record<string, string>,
  targetLabels?: Record<string, string>, targetWording?: NominalSiteWording, withHead = false) {
  const relation = selectedSpatialRelation(source), labels: Record<string, string> = {};
  const realizations = getBodySiteRelationDefinition(relation.relationText)?.realization;
  const governor = withHead && !realizations ? resolveActionRelationSurface(relation.relationText) : undefined;
  const nominal = targetWording && selectedNominalSiteLabels(targetWording);
  for (const adapter of registeredInstructionActionLocaleAdapters()) {
    if (!relation.targetText) continue;
    // A provider's selected English display is output, not the identity
    // against which another locale looks up its anatomical target.
    const target = localizedValue(nominal, adapter.locale) ?? (adapter.locale === "en" ? relation.targetText :
      localizedValue(targetLabels, adapter.locale) ??
      adapter.bodySiteTranslation?.(source.targetText ?? relation.targetText, relation.targetCoding?.code));
    if (!target) continue;
    const lexical = localizedConfig(realizations, adapter.locale);
    const prefix = relationHasSemanticClass(governor, "locative") ? localizeAdviceRelation(governor, adapter.locale) : undefined;
    const wording = prefix ? joinLocalizedTokens(adapter.locale, [prefix, target]) : adapter.bodySiteSpatialText?.(relation.relationText, target, "locative") ??
      (lexical?.strategy === "prefix" ? joinLocalizedTokens(adapter.locale, [lexical.surface, target])
        : lexical?.strategy === "suffix" ? joinLocalizedTokens(adapter.locale, [target, lexical.surface]) : undefined);
    if (wording) {
      const head = withHead && localizedValue(headLabels, adapter.locale);
      if (!withHead || head) labels[adapter.locale] = head ? joinLocalizedTokens(adapter.locale, [head, wording]) : wording;
    }
  }
  return labels;
}

/** The selected publication uses one label per actual argument per result. */
export function selectedArgumentPresenter(sourceLocale?:string) {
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
        getInstructionActionLocaleAdapter(locale).materialQualifier?.compose(noun, modifier, site.partitive)) ?? {};
      if(site.sourceLocale)i18n[site.sourceLocale] = site.source;
      result = { ...rest, normalized: i18n.en ?? site.source, i18n };
    } else if (site.kind === "counted-condition") {
      const input = { ...rest, i18n: site.baseLabels };
      const i18n: Record<string, string> = {};
      for (const locale of Object.keys(site.baseLabels ?? {})) {
        const provider = getInstructionActionLocaleAdapter(locale);
        const text = provider.locale === locale ? provider.renderCountedAdviceSituation?.(input) : undefined;
        if (text) i18n[locale] = text;
      }
      i18n[site.sourceLocale] = site.source;
      result = { ...rest, i18n };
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
      result = { ...rest, i18n: withMedicationSourceI18n(value.text, labels,false,sourceLocale) };
    } else if (site.kind === "spatial-site") {
      const base = site.base && argument(site.base);
      const relation = selectedSpatialRelation(site.relation);
      const labels = spatialNominalLabels(site.relation, base?.i18n, site.targetLabels, site.targetWording, !!base);
      let components = rest.components;
      if (!base && relation.targetText && components?.[0].role === "head" && components[0].text !== relation.targetText)
        components = [{ ...components[0], text: relation.targetText }, ...components.slice(1)];
      result = { ...rest, components, i18n: withMedicationSourceI18n(value.text, labels,false,sourceLocale) };
    } else if (site.kind === "nominal-site") {
      const labels = selectedNominalSiteLabels(site.wording);
      const i18n = { ...value.i18n, ...labels };
      if (!labels?.en && site.englishObjectWording) i18n.en = englishSiteObject(site.englishObjectWording);
      result = { ...rest, i18n: withMedicationSourceI18n(value.text, i18n,false,sourceLocale) };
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
  let conditions: WeakMap<CanonicalInstructionCondition, CanonicalInstructionCondition> | undefined;
  function condition<T extends CanonicalInstructionCondition>(value: T): T {
    if (!("operator" in value)) return argument(value) as T;
    const selected = conditions ??= new WeakMap();
    const previous = selected.get(value);
    if (previous) return previous as T;
    const agenda: Array<{ value: CanonicalInstructionCondition; next: number }> = [{ value, next: 0 }];
    while (agenda.length) {
      const node = agenda[agenda.length - 1], original = node.value;
      if (!("operator" in original)) {
        selected.set(original, argument(original) as CanonicalInstructionCondition);
      } else if (node.next < original.operands.length) {
        const child = original.operands[node.next++];
        if (!selected.has(child)) agenda.push({ value: child, next: 0 });
        continue;
      } else {
        let operands: CanonicalInstructionCondition[] | undefined;
        for (let i = 0; i < original.operands.length; i++) {
          const child = original.operands[i], current = selected.get(child)!;
          if (!operands && child !== current) operands = original.operands.slice(0, i);
          if (operands) operands.push(current);
        }
        selected.set(original, !operands ? original : original.operator === "not"
          ? { ...original, operands: [operands[0]] }
          : { ...original, operands });
      }
      agenda.pop();
    }
    return selected.get(value) as T;
  }
  function conditionRows<T extends { condition?: CanonicalInstructionCondition; conditionTiming?: AdviceArgument }>(
    values: T[]
  ): T[] {
    let rendered: T[] | undefined;
    for (let i = 0; i < values.length; i++) {
      const original = values[i], selected = original.condition ? condition(original.condition) : undefined;
      const timing = original.conditionTiming ? argument(original.conditionTiming) : undefined;
      const next = selected !== original.condition || timing !== original.conditionTiming
        ? { ...original, condition: selected, conditionTiming: timing } : original;
      if (next !== original && !rendered) rendered = values.slice(0, i);
      if (rendered) rendered.push(next);
    }
    return rendered ?? values;
  }
  return { argument, frame, frames, condition, conditionRows };
}


export function selectedSiteLabels(site: { nominalWording?: NominalSiteWording; i18n?: Record<string, string> }) {
  if (!site.nominalWording) return site.i18n;
  const rendered = selectedNominalSiteLabels(site.nominalWording);
  return !rendered ? site.i18n : site.nominalWording.includeHeadLabels ? { ...site.i18n, ...rendered } : rendered;
}

/** Fold only a selected Site coordination. Native combinations carry the
 * connective and actual nominal owners, never speculative display labels. */
export function selectedSiteCoordinationLabels(wording: HpsgSiteCoordinationWording): Record<string, string> | undefined {
  if (wording.kind !== "coordination") return selectedSiteLabels(wording);
  const values = new Map<HpsgSiteCoordinationWording, Record<string, string> | undefined>();
  const stack: Array<Extract<HpsgSiteCoordinationWording, { kind: "coordination" }>> = [wording];
  const operand = (node: HpsgSiteCoordinationWording, connector: Record<string, string>): Record<string, string> | undefined => {
    if (node.kind === "coordination") return values.get(node);
    const base = selectedSiteLabels(node);
    const labels = node.spatialRelation
      ? spatialNominalLabels(node.spatialRelation, { en: node.text ?? "", ...base },
          node.spatialRelation.targetCoding?.i18n, undefined, true)
      : base;
    const display: Record<string, string> = node.grouped ? { ...labels } : { en: node.text ?? "", ...labels };
    for (const locale of Object.keys(connector)) {
      if (!display[locale] && !node.grouped && !node.spatialRelation) display[locale] = node.text ?? "";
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
