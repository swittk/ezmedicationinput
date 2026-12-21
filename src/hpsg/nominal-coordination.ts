import { selectedNumberedSiteObject } from "../body-site-nominal";
import { argumentPresentation, type PresentationArgument } from "./argument-presentation";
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
  text: string, daughters: readonly SelectedInstructionNominal[], eventSelection = false
): AdviceArgument | undefined {
  const first = daughters[0]?.argument;
  // Only selected Event daughters can coordinate Time. A raw Action
  // must not also consume a pair of schedule alternatives as its object.
  if (!eventSelection && first?.role === AdviceArgumentRole.Time) return;
  if (daughters.length < 2 || !first || [
    AdviceArgumentRole.Activity, AdviceArgumentRole.Substance, AdviceArgumentRole.Object,
    AdviceArgumentRole.Material, AdviceArgumentRole.Site, AdviceArgumentRole.Time
  ].indexOf(first.role) < 0) return undefined;
  for (const daughter of daughters) {
    const argument = daughter.argument;
    if (argument.role !== first.role || !(argument.conceptId || argument.coding?.code ||
        argument.role === AdviceArgumentRole.Site && daughter.qualifiedSite)) return undefined;
  }
  const retainDaughters = first.role === AdviceArgumentRole.Substance || first.role === AdviceArgumentRole.Material ||
    first.role === AdviceArgumentRole.Site && daughters.some(({ argument }) => (argument as PresentationArgument)[argumentPresentation]);
  const i18n = retainDaughters ? undefined : composeNominalLabels(daughters);
  const codedNominals = (first.role === AdviceArgumentRole.Object || first.role === AdviceArgumentRole.Time) &&
    daughters.every(({ argument }) => argument.coding?.code && argument.conceptId === argument.coding.code) ||
    first.role === AdviceArgumentRole.Substance &&
    daughters.every(({ argument }) => argument.coding?.code && argument.coding.system === "http://snomed.info/sct");
  const components: AdviceArgument["components"] = codedNominals ? [] : undefined;
  if (components) for (let index = 0; index < daughters.length; index++) {
    if (index) components.push({ role: "qualifier", text: daughters[index].connector });
    const argument = daughters[index].argument;
    components.push({ role: "head", text: argument.normalized ?? argument.text, coding: argument.coding });
  }
  const result: PresentationArgument = { role: first.role, text, normalized: i18n?.en ?? text.toLowerCase(), i18n,
    ...(components ? { components } : {}) };
  if (retainDaughters) {
    // An authored list selects each noun's own number and article. The same
    // lexical Site on its own retains its normalized stock object wording.
    let numbered: SelectedInstructionNominal[] | undefined;
    if (first.role === AdviceArgumentRole.Site) for (let i = 0; i < daughters.length; i++) {
      const daughter = daughters[i], argument: PresentationArgument = daughter.argument;
      const object = argument[argumentPresentation];
      if (object?.kind !== "english-object" || !argument.coding?.code) continue;
      const parts = selectedNumberedSiteObject(object.parts, argument.text);
      if (parts === object.parts) continue;
      const selected: PresentationArgument = { ...argument, [argumentPresentation]: { kind: "english-object", parts } };
      (numbered ??= daughters.slice())[i] = { ...daughter, argument: selected };
    }
    result[argumentPresentation] = { kind: "coordinated-nominal", daughters: numbered ?? daughters };
  }
  return result;
}

/** One registered material, or a composition of selected lexical daughters. */
export function selectedMaterialNominal(argument: AdviceArgument | undefined): boolean {
  if (!argument || argument.role !== AdviceArgumentRole.Substance && argument.role !== AdviceArgumentRole.Material) return false;
  return !!(argument.conceptId || argument.coding?.code || argument.codings?.length ||
    (argument as PresentationArgument)[argumentPresentation]?.kind === "coordinated-nominal");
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
