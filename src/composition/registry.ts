/** Internal authoring entry. Public parsing imports runtime-registry directly. */
import {families,installation,recognize as runtimeRecognize} from "./runtime-registry";
import {assertOriginalLexicalSources} from "./source-certificate";
import {compileBoundedGrammar} from "./bounded";
import {originalReceipts} from "./registered-source";
import {completedUtterance} from "./grammar/program/completion";
import {medicationGrammarFamilies} from "./language-families";
import type {Grammar} from "./kernel";
import type {GrammarFamily} from "./family";
import type {CompositionSourceContext} from "./source-context";
export {families,configuredFamily} from "./runtime-registry";
export type {GrammarFamily} from "./family";
function authoring(declarations:readonly GrammarFamily[],eager:boolean,roots?:Grammar["lexicalPorts"],
  getExtensions?:(locale:string)=>readonly GrammarFamily[]){
  return installation(declarations,eager,g=>{
    assertOriginalLexicalSources(g.lexicalPorts);
    if(new Set(g.lexicalPorts).size!==g.lexicalPorts.length)throw TypeError("Duplicate original lexical port owner");
    const checked=compileBoundedGrammar(g,{requireLexicalWork:true});
    return (ctx:CompositionSourceContext,withProof=false)=>{
      // The proof and parse use the very same complete original tape.
      const facts=originalReceipts(g.lexicalPorts,ctx);
      const sourceCertificate=withProof?checked.sourceCertificate(ctx.limit,facts,ctx.tokens,ctx):undefined;
      return {...checked.parse(ctx.limit,facts,roots,ctx.tokens,ctx),sourceCertificate};
    };
  },getExtensions);
}
export function install(declarations:readonly GrammarFamily[],roots?:Grammar["lexicalPorts"],
  getExtensions?:(locale:string)=>readonly GrammarFamily[]){
  const selected=authoring(declarations,true,roots,getExtensions);
  return Object.assign((ctx:CompositionSourceContext)=>selected(ctx),{withSourceCertificate:(ctx:CompositionSourceContext)=>selected(ctx,true)});
}
const selected=authoring(families,false,[completedUtterance],medicationGrammarFamilies);
export const recognize=Object.assign((ctx:CompositionSourceContext)=>runtimeRecognize(ctx),{
  withSourceCertificate:(ctx:CompositionSourceContext)=>selected(ctx,true)
});
