/** Shared clinical facts from authored coding templates. Interpreting source
 * tokens or realizing the wording is not necessary to read a registered code. */
import source from "./advice-rules.json";
import { SNOMED_SYSTEM } from "./snomed";
import { AdviceArgumentRole, AdvicePolarity } from "./types";

export function adviceDefinitionSystem(system: string | undefined): string {
  return system?.trim() || SNOMED_SYSTEM;
}

export function additionalInstructionHasAdministrationAmount(system: string, code: string): boolean {
  for (const rule of source.rules) {
    if (rule.definition.code !== code || adviceDefinitionSystem(rule.definition.system) !== system) continue;
    for (const frame of rule.frames) {
      if (frame.predicate.semanticClass !== "administration" || ("polarity" in frame && frame.polarity === AdvicePolarity.Negate)) continue;
      for (const argument of frame.args) if (argument.role === AdviceArgumentRole.Amount) return true;
    }
    // The first registered template owns this coding, even if it supplies no amount.
    return false;
  }
  return false;
}
