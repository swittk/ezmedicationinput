import { compileGrammar, type Grammar, type Lexeme } from "./kernel";
import type { HpsgClauseContext } from "../hpsg/rule-context";
import { actionLexicalPorts, actionLexicalReceipts, actionRules } from "./grammar/action";
import { actionMember } from "./grammar/action/member";
import { temporalLexicalPorts, temporalLexicalReceipts, temporalRules } from "./grammar/temporal";
import { markerLexicalReceipts, programLexicalPorts, programRules } from "./grammar/program";

/** A family may supply only registered lexical sources and productions.
 * The generic chart has no family discriminators or post-selection hooks. */
export interface GrammarFamily {
  readonly lexicalPorts: Grammar["lexicalPorts"];
  readonly phraseRules: Grammar["phraseRules"];
  readonly lexicalReceipts: (context: HpsgClauseContext) => readonly Lexeme<any>[];
}
const families: readonly GrammarFamily[] = [
  { lexicalPorts: actionLexicalPorts, lexicalReceipts: actionLexicalReceipts, phraseRules: [...actionRules, actionMember] },
  { lexicalPorts: temporalLexicalPorts, lexicalReceipts: temporalLexicalReceipts, phraseRules: temporalRules },
  { lexicalPorts: programLexicalPorts, lexicalReceipts: markerLexicalReceipts, phraseRules: programRules }
];
export function install(families: readonly GrammarFamily[]) {
  const lexicalPorts: Array<Grammar["lexicalPorts"][number]> = [];
  const phraseRules: Array<Grammar["phraseRules"][number]> = [];
  for (const family of families) { lexicalPorts.push(...family.lexicalPorts); phraseRules.push(...family.phraseRules); }
  const grammar = compileGrammar({lexicalPorts, phraseRules});
  return (context: HpsgClauseContext) => {
    const facts: Lexeme<any>[] = [];
    for (const family of families) for (const receipt of family.lexicalReceipts(context)) facts.push(receipt);
    return grammar.parse(context.limit, facts);
  };
}
export const recognize = install(families);
