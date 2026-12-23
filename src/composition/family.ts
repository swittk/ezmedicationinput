import type { ParseOptions } from "../types";
import type { Grammar } from "./kernel";

/** A family may supply only registered lexical sources and productions.
 * The generic chart has no family discriminators or post-selection hooks. */
export interface GrammarFamily {
  /** Original terminology catalogs that alter the set of licensed source
   * forms. Specialization happens once per immutable catalog revision, before
   * deduction, and every configured installation is checked by the same compiler. */
  readonly configured?: {
    /** Uses the original effective locale and native vocabulary revision. */
    readonly byLocale?:true;
    readonly catalogKeys: readonly (keyof ParseOptions)[];
    readonly using: (options:ParseOptions)=>GrammarFamily;
  };
  readonly lexicalPorts: Grammar["lexicalPorts"];
  readonly phraseRules: Grammar["phraseRules"];
}
