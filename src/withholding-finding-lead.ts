import { getMedicationInstructionAction, resolveMedicationInstructionActionCandidate } from "./instruction-action-terminology";
import { medicationConditionAtomLexeme, medicationConditionLexicalFeatures } from "./medication-condition";
import { resolveSymptomDefinition } from "./symptom-terminology";

/** A registered withholding Action can receive "for <finding>" as its
 * condition, as it receives "if <finding>". The original finding lexeme
 * decides: a measured predicate or a registered symptom is a condition,
 * while a duration or any other complement keeps its own reading. */
export function withholdingFindingLead(verb: string, complement: string, locale?: string): boolean {
  const action = resolveMedicationInstructionActionCandidate(verb);
  if (action?.semanticClass !== "withhold-administration" &&
      (!action || action !== getMedicationInstructionAction("hold"))) return false;
  const atom = complement.split(/[,;!?\n]|\.(?!\d)|\s(?:and|or)\s/iu)[0].trim();
  if (!atom) return false;
  const expression = medicationConditionAtomLexeme(atom, medicationConditionLexicalFeatures(locale)).expression;
  return expression?.kind === "predicate" && expression.value.kind === "measurement" ||
    !!resolveSymptomDefinition(atom);
}
