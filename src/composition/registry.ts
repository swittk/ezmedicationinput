import {issuedIn} from "./original-source";
import {compileBoundedGrammar} from "./bounded";
import type {Grammar,Lexeme} from "./kernel";
import type {CompositionSourceContext} from "./source-context";
import type {GrammarFamily} from "./family";
import {certifiedDirectiveGrammar} from "./grammar/directive-scope/certified";
import {measuredActionGrammar} from "./grammar/action/certified";
import {certifiedTemporalGrammar} from "./grammar/temporal/certified";
import {completionGrammar,completedUtterance} from "./grammar/program/completion";
export type {GrammarFamily} from "./family";

// One installed grammar. A family without a proven composition contract
// remains uninstalled; it is never tried as a fallback on unsupported input.
export const families: readonly GrammarFamily[] = [measuredActionGrammar,certifiedTemporalGrammar,certifiedDirectiveGrammar,completionGrammar];
export function install(families: readonly GrammarFamily[], roots?:Grammar["lexicalPorts"]) {
  const lexicalPorts: Array<Grammar["lexicalPorts"][number]> = [];
  const phraseRules: Array<Grammar["phraseRules"][number]> = [];
  for (const family of families) { lexicalPorts.push(...family.lexicalPorts); phraseRules.push(...family.phraseRules); }
  const grammar = compileBoundedGrammar({lexicalPorts, phraseRules});
  const providers = families.map(family => ({
    producer: family.lexicalReceipts, ports: new Set(family.lexicalPorts)
  }));
  return (context: CompositionSourceContext) => {
    const facts: Lexeme<any>[] = [];
    const scopes=new Map<object,CompositionSourceContext>();
    // Only the installed original provider issues facts. Another family's
    // output port being valid for the union grammar grants no authority here.
    for (const {producer,ports} of providers) {
      const scope={...context};scopes.set(producer,scope);
      for(const receipt of producer(scope)){
        if(!ports.has(receipt.port))throw TypeError("Undeclared provider output port: "+receipt.port.id);
        if(!issuedIn(receipt,scope))throw TypeError("Unissued original lexical reading: "+receipt.port.id);
        facts.push({...receipt,producer});
      }
    }
    return grammar.parse(context.limit, facts, roots, context.tokens,undefined,scopes);
  };
}
export const recognize = install(families,[completedUtterance]);
