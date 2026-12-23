import type { Grammar, Lexeme } from "./kernel";
import type { CompositionSourceContext } from "./source-context";

/** A family may supply only registered lexical sources and productions.
 * The generic chart has no family discriminators or post-selection hooks. */
export interface GrammarFamily {
  readonly lexicalPorts: Grammar["lexicalPorts"];
  readonly phraseRules: Grammar["phraseRules"];
  readonly lexicalReceipts: (context: CompositionSourceContext) => readonly Lexeme<any>[];
}
