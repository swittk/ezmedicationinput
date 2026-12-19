import { AdvicePolarity, type AdviceArgument, type AdviceFrame, type CanonicalAdditionalInstructionExpr } from "./types";
import type { HpsgConditionFeature } from "./hpsg/signature";
import { registeredInstructionActionLocaleAdapters } from "./instruction-locale-providers";
import { localizedValue } from "./localization";
import { realizeSelectedOpaqueDirective } from "./instruction-graph";

/** Only the completed native tail's scope owner supplies its force. Keep its
 * raw row/source and unknown operand intact; locale wording carries that same
 * scope through ordinary additional-instruction export, including fresh wires. */
export function renderOpaqueInstructionScope(
  instruction: CanonicalAdditionalInstructionExpr, owner: AdviceFrame, argument: AdviceArgument,
  conditions?: readonly HpsgConditionFeature[], explicitProhibition?: boolean,
  scope?: Pick<AdviceFrame, "span" | "sourceText">
): CanonicalAdditionalInstructionExpr {
  if (owner.polarity !== AdvicePolarity.Negate && !owner.modality && !conditions?.length) return instruction;
  const selectedConditions = conditions?.map(condition => ({
    kind: condition.relation, text: condition.text,
    span: { start: condition.sourceStart, end: condition.sourceEnd },
    ...(condition.predicate ? { condition: condition.predicate } : {}),
    ...(condition.predicateTiming ? { conditionTiming: condition.predicateTiming } : {})
  }));
  let i18n: Record<string, string> | undefined;
  const wordingOwner = scope ? { ...owner, ...scope } : owner;
  for (const adapter of registeredInstructionActionLocaleAdapters()) {
    const body = localizedValue(argument.i18n, adapter.locale) ?? argument.text;
    const text = realizeSelectedOpaqueDirective(wordingOwner, body, adapter.locale, selectedConditions, explicitProhibition);
    if (instruction.i18n?.[adapter.locale] !== text) {
      if (!i18n) i18n = { ...instruction.i18n };
      i18n[adapter.locale] = text;
    }
  }
  return i18n ? { ...instruction, i18n } : instruction;
}
