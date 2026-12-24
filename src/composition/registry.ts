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
/** Explicit authoring only. Different chart queries on the same authenticated
 * source tape may use the same complete check; the prospective report itself
 * never depends on which result ports its consumer asks the chart to return. */
export function inspectConfigured(declarations:readonly GrammarFamily[],
  getExtensions?:(locale:string)=>readonly GrammarFamily[],eager=false){
  return installation(declarations,eager,g=>{
    assertOriginalLexicalSources(g.lexicalPorts);
    if(new Set(g.lexicalPorts).size!==g.lexicalPorts.length)throw TypeError("Duplicate original lexical port owner");
    const checked=compileBoundedGrammar(g,{requireLexicalWork:true});
    return (ctx:CompositionSourceContext)=>{
      const facts=originalReceipts(g.lexicalPorts,ctx);
      return {chart:(roots?:Grammar["lexicalPorts"])=>checked.parse(ctx.limit,facts,roots,ctx.tokens,ctx),
        certificate:()=>checked.sourceCertificate(ctx.limit,facts,ctx.tokens,ctx)};
    };
  },getExtensions);
}
function authoring(declarations:readonly GrammarFamily[],eager:boolean,roots?:Grammar["lexicalPorts"],
  getExtensions?:(locale:string)=>readonly GrammarFamily[]){
  const prepare=inspectConfigured(declarations,getExtensions,eager);
  return (ctx:CompositionSourceContext,withProof=false)=>{
    const original=prepare(ctx),sourceCertificate=withProof?original.certificate():undefined;
    return {...original.chart(roots),sourceCertificate};
  };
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
