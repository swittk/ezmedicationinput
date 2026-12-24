/** Shared clinical facts from authored coding templates. Interpreting source
 * tokens or realizing the wording is not necessary to read a registered code. */
import source from "./advice-rules.json";
import terminology from "./advice-terminology.json";
import { SNOMED_SYSTEM } from "./snomed";
import { AdviceArgumentRole, AdvicePolarity, type MedicationInstructionConceptDefinition } from "./types";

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

/** Shared declaration of a coded method modifier and the predicates licensing it. */
export interface DeclaredMethodManner {
  concept: string;
  predicateSemanticClasses: string[];
  localeAliases: Record<string, string[]>;
}

export const adviceMethodMannerNouns: MedicationInstructionConceptDefinition[] = [];
const mannersByPredicate = new Map<string, string[]>();
for (const rule of source.rules) {
  const m: DeclaredMethodManner | undefined = "methodManner" in rule.matcher ? rule.matcher.methodManner : undefined;
  if (!m) continue;
  // A coding matcher alone does not introduce a lexical noun. Use the actual
  // registered manner lexeme (including alternate surfaces of the same concept).
  const lexemes = terminology.concepts.filter(c => c.semanticClass === "manner_style" && c.conceptId === m.concept);
  if (!lexemes.length) continue;
  const d = rule.definition;
  adviceMethodMannerNouns.push({
    code: m.concept, role: AdviceArgumentRole.Manner, display: lexemes[0].lemma,
    aliases: lexemes.map(c => c.surface), i18n: { th: d.thai }, localeAliases: m.localeAliases,
    coding: { system: adviceDefinitionSystem(d.system), code: d.code, display: d.display }
  });
  for (const predicate of m.predicateSemanticClasses) {
    let ids = mannersByPredicate.get(predicate);
    if (!ids) mannersByPredicate.set(predicate, ids = []);
    ids.push(m.concept);
  }
}
export function methodMannerConcepts(semanticClass: string | undefined, own?: string[]) {
  const inherited = semanticClass && mannersByPredicate.get(semanticClass);
  return inherited ? Array.from(new Set([...(own ?? []), ...inherited])) : own?.slice();
}
