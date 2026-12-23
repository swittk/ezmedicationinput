import {procedureRules} from "./grammar/procedure";
import { programPort } from "./domain";
import { compileGrammar, type Grammar, type Lexeme } from "./kernel";
import type { CompositionSourceContext } from "./source-context";
import { actionLexicalPorts, actionLexicalReceipts, actionRules } from "./grammar/action";
import { actionMember } from "./grammar/action/member";
import { directiveScopeLexicalPorts, directiveScopeLexicalReceipts, directiveScopeRules } from "./grammar/directive-scope";
import { temporalLexicalPorts, temporalLexicalReceipts, temporalRules } from "./grammar/temporal";
import { coordinationPorts, coordinationReceipts, positiveCoordination } from "./grammar/coordination";
import { markerLexicalReceipts, programLexicalPorts, programRules } from "./grammar/program";

/** A family may supply only registered lexical sources and productions.
 * The generic chart has no family discriminators or post-selection hooks. */
export interface GrammarFamily {
  readonly lexicalPorts: Grammar["lexicalPorts"];
  readonly phraseRules: Grammar["phraseRules"];
  readonly lexicalReceipts: (context: CompositionSourceContext) => readonly Lexeme<any>[];
}
const families: readonly GrammarFamily[] = [
  {lexicalPorts:[],lexicalReceipts:()=>[],phraseRules:procedureRules},
  { lexicalPorts: actionLexicalPorts, lexicalReceipts: actionLexicalReceipts, phraseRules: [...actionRules, actionMember] },
  { lexicalPorts: directiveScopeLexicalPorts, lexicalReceipts: directiveScopeLexicalReceipts, phraseRules: directiveScopeRules },
  { lexicalPorts: temporalLexicalPorts, lexicalReceipts: temporalLexicalReceipts, phraseRules: temporalRules },
  { lexicalPorts: coordinationPorts, lexicalReceipts: coordinationReceipts, phraseRules: positiveCoordination },
  { lexicalPorts: programLexicalPorts, lexicalReceipts: markerLexicalReceipts, phraseRules: programRules }
];
export function install(families: readonly GrammarFamily[], roots?:Grammar["lexicalPorts"]) {
  const lexicalPorts: Array<Grammar["lexicalPorts"][number]> = [];
  const phraseRules: Array<Grammar["phraseRules"][number]> = [];
  for (const family of families) { lexicalPorts.push(...family.lexicalPorts); phraseRules.push(...family.phraseRules); }
  const grammar = compileGrammar({lexicalPorts, phraseRules});
  const providers = families.map(family => ({
    producer: family.lexicalReceipts, ports: new Set(family.lexicalPorts)
  }));
  return (context: CompositionSourceContext) => {
    const facts: Lexeme<any>[] = [];
    // Only the installed original provider issues facts. Another family's
    // output port being valid for the union grammar grants no authority here.
    for (const {producer, ports} of providers) for (const receipt of producer(context)) {
      if (!ports.has(receipt.port)) throw TypeError("Undeclared provider output port: " + receipt.port.id);
      facts.push({ ...receipt, producer });
    }
    return grammar.parse(context.limit, facts, roots);
  };
}
export const recognize = install(families,[programPort]);
