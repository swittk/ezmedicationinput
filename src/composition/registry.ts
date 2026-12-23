import {divisionGrammar} from "./grammar/quantity-division";
import {compileGrammar, type Grammar, type Lexeme} from "./kernel";
import {programPort} from "./domain";
import type {CompositionSourceContext} from "./source-context";
import type {GrammarFamily} from "./family";
export type {GrammarFamily} from "./family";
import {actionGrammar} from "./grammar/action";
import {temporalGrammar} from "./grammar/temporal";
import {programGrammar} from "./grammar/program";
import {coordinationGrammar} from "./grammar/coordination";
import {preparationGrammar} from "./grammar/preparation";
import {procedureGrammar} from "./grammar/procedure";
import {directiveScopeGrammar} from "./grammar/directive-scope";

export const families: readonly GrammarFamily[] = [divisionGrammar,preparationGrammar,procedureGrammar,actionGrammar,directiveScopeGrammar,temporalGrammar,coordinationGrammar,programGrammar];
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
