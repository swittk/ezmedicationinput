import {phaseReferenceGrammar} from "./grammar/temporal/phase-reference";
import {uncodedSentenceGrammar} from "./grammar/program/opaque";
import {measurementGrammar} from "./grammar/quantity/measurement";
import {finiteCareSequence} from "./grammar/procedure/certified-sequence";
import {magnitudeGrammar} from "./grammar/quantity/magnitude";
import {dimensionalGrammar} from "./grammar/dimensional/certified";
import {certifiedAnatomyGrammar} from "./grammar/anatomy/certified";
import {inferMedicationLocale} from "../locale-detection";
import {providerRevision} from "../native-callbacks";
import type {ParseOptions} from "../types";
import {catalogSnapshot} from "./catalog-snapshot";
import {originalReceipts} from "./registered-source";
import {assertOriginalLexicalSources} from "./source-certificate";
import {compileBoundedGrammar} from "./bounded";
import type {Grammar} from "./kernel";
import type {CompositionSourceContext} from "./source-context";
import type {GrammarFamily} from "./family";
import {certifiedDivisionGrammar} from "./grammar/quantity-division/certified";
import {indicationGrammar} from "./grammar/indication";
import {certifiedDirectiveGrammar} from "./grammar/directive-scope/certified";
import {measuredActionGrammar} from "./grammar/action/certified";
import {certifiedTemporalGrammar,certifiedTimeLists,certifiedAbsoluteDates} from "./grammar/temporal/certified";
import {unitGrammar} from "./grammar/quantity/unit";
import {certifiedMealVectorGrammar} from "./grammar/temporal/meal-vector";
import {certifiedProductGrammar} from "./grammar/preparation/certified";
import {certifiedCoordinationGrammar} from "./grammar/coordination/certified";
import {connectiveGrammar} from "./grammar/program/markers";
import {completionGrammar,completedUtterance} from "./grammar/program/completion";
export type {GrammarFamily} from "./family";

// One installed grammar. A family without a proven composition contract
// remains uninstalled; it is never tried as a fallback on unsupported input.
export const families: readonly GrammarFamily[] = [magnitudeGrammar,measurementGrammar,measuredActionGrammar,certifiedAnatomyGrammar,dimensionalGrammar,certifiedAbsoluteDates,certifiedTemporalGrammar,phaseReferenceGrammar,certifiedTimeLists,unitGrammar,certifiedMealVectorGrammar,certifiedDivisionGrammar,certifiedDirectiveGrammar,indicationGrammar,connectiveGrammar,finiteCareSequence,certifiedProductGrammar,certifiedCoordinationGrammar,uncodedSentenceGrammar,completionGrammar];
function compileInstallation(families: readonly GrammarFamily[], roots?:Grammar["lexicalPorts"]) {
  const lexicalPorts: Array<Grammar["lexicalPorts"][number]> = [];
  const phraseRules: Array<Grammar["phraseRules"][number]> = [];
  for (const family of families) { lexicalPorts.push(...family.lexicalPorts); phraseRules.push(...family.phraseRules); }
  const grammar = compileBoundedGrammar({lexicalPorts, phraseRules},{requireLexicalWork:true});
  assertOriginalLexicalSources(lexicalPorts);
  if(new Set(lexicalPorts).size!==lexicalPorts.length)throw TypeError("Duplicate original lexical port owner");
  return (context: CompositionSourceContext,withProof=false) => {
    const facts=originalReceipts(lexicalPorts,context);
    // Audit runs are indivisible: a caller cannot remove a legitimate
    // competing reading from the proof while keeping it in this parse.
    const sourceCertificate=withProof?grammar.sourceCertificate(context.limit,facts,context.tokens,context):undefined;
    return {...grammar.parse(context.limit,facts,roots,context.tokens,context),sourceCertificate};
  };
}
/** One compiled registry per combination of actual terminology sources. The
 * weak keys are catalog objects, never the input SIG or emitted values. */
export function install(declarations:readonly GrammarFamily[], roots?:Grammar["lexicalPorts"]){
  const stock=compileInstallation(declarations,roots);
  const configured=declarations.filter(f=>f.configured);
  const expose=(select:typeof stock)=>Object.assign((ctx:CompositionSourceContext)=>select(ctx),{
    withSourceCertificate:(ctx:CompositionSourceContext)=>select(ctx,true)});
  if(!configured.length)return expose(stock);
  type Cache={byCatalog:WeakMap<object,Cache>;parse?:typeof stock};
  const root:Cache={byCatalog:new WeakMap()},absent={};
  const useLocale=configured.some(f=>f.configured!.byLocale);
  let locales=new Map<string,Cache>(),revision=providerRevision;
  return expose((ctx:CompositionSourceContext,withProof=false)=>{
    const opts=ctx.options;
    let cursor=root,resolved:ParseOptions|undefined;
    if(useLocale){
      if(revision!==providerRevision){revision=providerRevision;locales=new Map();}
      const locale=opts?.locale??inferMedicationLocale(ctx.state.input)??"en";
      let entry=locales.get(locale);if(!entry)locales.set(locale,entry={byCatalog:new WeakMap()});
      cursor=entry;resolved={...opts,locale};
    }
    for(const family of configured)for(const key of family.configured!.catalogKeys){
      const ref=opts?.[key];
      if(ref!==undefined && (ref===null || typeof ref!=="object"))throw TypeError("The configured lexical catalog must be an object: "+key);
      const id=ref===undefined?absent:catalogSnapshot(ref);
      if(ref!==undefined){
        if(!resolved)resolved={...opts};
        Object.defineProperty(resolved,key,{value:id,configurable:true,enumerable:true});
      }
      let next=cursor.byCatalog.get(id);
      if(!next){next={byCatalog:new WeakMap()};cursor.byCatalog.set(id,next);}
      cursor=next;
    }
    if(!resolved)return stock(ctx,withProof);
    if(!cursor.parse)cursor.parse=compileInstallation(declarations.map(f=>
      f.configured&&(f.configured.byLocale||f.configured.catalogKeys.some(key=>opts?.[key]!==undefined))?f.configured.using(resolved!):f),roots);
    return cursor.parse({...ctx,options:resolved},withProof);
  });
}
export const recognize = install(families,[completedUtterance]);
