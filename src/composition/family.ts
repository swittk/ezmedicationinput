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

/** A locale-dependent family is always specialized before the stock engine
 * consumes it. Only explicit callers of the default declaration need that
 * instance, and both collections must share the same port identities. */
export function localizedFamily(defaults:()=>GrammarFamily, configured:NonNullable<GrammarFamily["configured"]>):GrammarFamily{
  let base:GrammarFamily|undefined;
  return {configured,
    get lexicalPorts(){return (base??=defaults()).lexicalPorts;},
    get phraseRules(){return (base??=defaults()).phraseRules;}
  };
}
