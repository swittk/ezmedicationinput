import {families,installation,type GrammarFamily} from "../../src/composition/runtime-registry";
import {compileGrammar,type Grammar} from "../../src/composition/kernel";
import {originalReceipts} from "../../src/composition/registered-source";
import type {CompositionSourceContext} from "../../src/composition/source-context";

/** Observe the actual runtime chart at a specific grammar root, not a full
 * static authoring proof. No parsed input, selected result or proof is cached. */
export function chartFor(roots?:Grammar["lexicalPorts"],extensions:readonly GrammarFamily[]=[]){
 return installation(extensions.length?[...families,...extensions]:families,false,g=>{
  const engine=compileGrammar(g,"runtime");
  return (ctx:CompositionSourceContext)=>engine.parse(ctx.limit,originalReceipts(g.lexicalPorts,ctx),roots,ctx.tokens,ctx);
 });
}
