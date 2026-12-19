import { siteArgumentPresentation, type SitePresentationArgument } from "./site-argument-presentation";
import type { AdviceArgument } from "../types";
import { AdviceArgumentRole } from "../types";
import { composeLocalizedRecords, localizedValue } from "../localization";
import { joinLocalizedTokens } from "../locale-realization";
import { ACTION_COORDINATION_CONNECTOR_I18N } from "./lexical-classes";

export interface SelectedInstructionNominal {
  argument: AdviceArgument;
  /** The lexical connective introducing this daughter; empty for the head. */
  connector: string;
  /** The anatomical head and its own relative predicate were selected together. */
  qualifiedSite?: true;
}

/** A homogeneous nominal coordination combines selected lexical daughters.
 * It does not split text or recognize their meanings again. */
export function coordinateInstructionNominals(
  text: string, daughters: readonly SelectedInstructionNominal[]
): AdviceArgument | undefined {
  const first = daughters[0]?.argument;
  if (daughters.length < 2 || !first || [
    AdviceArgumentRole.Activity, AdviceArgumentRole.Substance, AdviceArgumentRole.Object,
    AdviceArgumentRole.Material, AdviceArgumentRole.Site
  ].indexOf(first.role) < 0) return undefined;
  for (const daughter of daughters) {
    const argument = daughter.argument;
    if (argument.role !== first.role || !(argument.conceptId || argument.coding?.code ||
        argument.role === AdviceArgumentRole.Site && daughter.qualifiedSite)) return undefined;
  }
  const selectedSite = first.role === AdviceArgumentRole.Site &&
    daughters.some(({ argument }) => (argument as SitePresentationArgument)[siteArgumentPresentation]);
  const i18n = selectedSite ? undefined : composeNominalLabels(daughters);
  const codedNominals = first.role === AdviceArgumentRole.Object &&
    daughters.every(({ argument }) => argument.coding?.code && argument.conceptId === argument.coding.code) ||
    first.role === AdviceArgumentRole.Substance &&
    daughters.every(({ argument }) => argument.coding?.code && argument.coding.system === "http://snomed.info/sct");
  const components: AdviceArgument["components"] = codedNominals ? [] : undefined;
  if (components) for (let index = 0; index < daughters.length; index++) {
    if (index) components.push({ role: "qualifier", text: daughters[index].connector });
    const argument = daughters[index].argument;
    components.push({ role: "head", text: argument.normalized ?? argument.text, coding: argument.coding });
  }
  const result: SitePresentationArgument = { role: first.role, text, normalized: i18n?.en ?? text.toLowerCase(), i18n,
    ...(components ? { components } : {}) };
  if (selectedSite) result[siteArgumentPresentation] = { kind: "coordinated-nominal", daughters };
  return result;
}

export function composeNominalLabels(daughters: readonly SelectedInstructionNominal[]) {
  return composeLocalizedRecords(daughters.map(daughter => daughter.argument.i18n),
    (values, locale) => {
      let result = values[0];
      for (let index = 1; index < values.length; index++) {
        const connector = daughters[index].connector;
        result = connector === "," ? result + ", " + values[index]
          : joinLocalizedTokens(locale, [result,
            localizedValue(ACTION_COORDINATION_CONNECTOR_I18N[connector], locale) ?? connector, values[index]]);
      }
      return result;
    });
}
