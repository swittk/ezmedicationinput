import type { ParseOptions } from "../types";
import type { Grammar, Lexeme } from "./kernel";
import type { CompositionSourceContext } from "./source-context";

/** A family may supply only registered lexical sources and productions.
 * The generic chart has no family discriminators or post-selection hooks. */
export interface GrammarFamily {
  /** Original terminology catalogs that alter the set of licensed source
   * forms. Specialization happens once per actual catalog identity, before
   * deduction, and every configured installation is checked by the same compiler. */
  readonly configured?: {
    readonly catalogKeys: readonly (keyof ParseOptions)[];
    readonly using: (options:ParseOptions)=>GrammarFamily;
  };
  readonly lexicalPorts: Grammar["lexicalPorts"];
  readonly phraseRules: Grammar["phraseRules"];
  readonly lexicalReceipts: (context: CompositionSourceContext) => readonly Lexeme<any>[];
}
