import { getMedicationInstructionAction, resolveMedicationInstructionActionCandidate } from "./instruction-action-terminology";
import { conditionSourceLexemes, medicationConditionAtomLexeme, medicationConditionLexicalFeatures,
  medicationGuardClauseBoundary } from "./medication-condition";
import { resolveSymptomDefinition } from "./symptom-terminology";

/** A registered withholding Action can receive "for <finding>" as its
 * condition, as it receives "if <finding>". The original finding lexeme
 * decides: a measured predicate or a registered symptom is a condition,
 * while a duration or any other complement keeps its own reading. */
export function withholdingFindingLead(verb: string, complement: string, locale?: string): boolean {
  const action = resolveMedicationInstructionActionCandidate(verb);
  if (action?.semanticClass !== "withhold-administration" &&
      (!action || action !== getMedicationInstructionAction("hold"))) return false;
  // The locale provider owns the clause boundary and Boolean atom extents.
  const lexicon = medicationConditionLexicalFeatures(locale);
  const first = conditionSourceLexemes(complement, 0, medicationGuardClauseBoundary(complement), lexicon)[0];
  if (!first || first.operator) return false;
  const atom = complement.slice(first.start, first.end);
  const expression = medicationConditionAtomLexeme(atom, lexicon).expression;
  return expression?.kind === "predicate" && expression.value.kind === "measurement" ||
    !!resolveSymptomDefinition(atom);
}
