import {residualCompletionGrammar} from "./grammar/program/residual";
import {phaseReferenceGrammar} from "./grammar/temporal/phase-reference";
import {uncodedSentenceGrammar} from "./grammar/program/opaque";
import {measurementGrammar} from "./grammar/quantity/measurement";
import {finiteCareSequence} from "./grammar/procedure/certified-sequence";
import {magnitudeGrammar} from "./grammar/quantity/magnitude";
import {dimensionalGrammar} from "./grammar/dimensional/certified";
import {certifiedAnatomyGrammar} from "./grammar/anatomy/certified";
import {resolvedMedicationSourceLocale} from "../locale-detection";
import {providerRevision} from "../native-callbacks";
import type {ParseOptions} from "../types";
import {medicationGrammarFamilies} from "./language-families";
import {originalReceipts} from "./registered-source";
import {assertOriginalLexicalSources} from "./source-certificate";
import {compileBoundedGrammar} from "./bounded";
import {compileGrammar} from "./kernel";
import type {Grammar} from "./kernel";
import type {CompositionSourceContext} from "./source-context";
import type {GrammarFamily} from "./family";
import {certifiedDivisionGrammar} from "./grammar/quantity-division/certified";
import {indicationGrammar} from "./grammar/indication";
import {certifiedDirectiveGrammar} from "./grammar/directive-scope/certified";
import {measuredActionGrammar} from "./grammar/action/certified";
import {certifiedTemporalGrammar,certifiedTreatmentCycles,certifiedMonthlyGrammar,certifiedWeeklyGrammar,certifiedTimeLists,certifiedAbsoluteDates,certifiedCalendarExceptions} from "./grammar/temporal/certified";
import {unitGrammar} from "./grammar/quantity/unit";
import {certifiedMealVectorGrammar} from "./grammar/temporal/meal-vector";
import {certifiedProductGrammar} from "./grammar/preparation/certified";
import {certifiedCoordinationGrammar} from "./grammar/coordination/certified";
import {connectiveGrammar} from "./grammar/program/markers";
import {completionGrammar,completedUtterance} from "./grammar/program/completion";
export type {GrammarFamily} from "./family";

// One installed grammar. A family without a proven composition contract
// remains uninstalled; it is never tried as a fallback on unsupported input.
export const families: readonly GrammarFamily[] = [magnitudeGrammar,measurementGrammar,measuredActionGrammar,certifiedAnatomyGrammar,dimensionalGrammar,certifiedAbsoluteDates,certifiedCalendarExceptions,certifiedTemporalGrammar,certifiedTreatmentCycles,certifiedMonthlyGrammar,certifiedWeeklyGrammar,phaseReferenceGrammar,certifiedTimeLists,unitGrammar,certifiedMealVectorGrammar,certifiedDivisionGrammar,certifiedDirectiveGrammar,indicationGrammar,connectiveGrammar,finiteCareSequence,certifiedProductGrammar,certifiedCoordinationGrammar,uncodedSentenceGrammar,residualCompletionGrammar,completionGrammar];
/** The report and the live cache specialize the same original declarations. */
export function configuredFamily(f:GrammarFamily,options:ParseOptions):GrammarFamily {
  const c=f.configured;
  return c&&(c.byLocale||c.catalogKeys.some(key=>options[key]!==undefined))?c.using(options):f;
}
function compileInstallation(authoring:boolean,families: readonly GrammarFamily[], roots?:Grammar["lexicalPorts"]) {
  const lexicalPorts: Array<Grammar["lexicalPorts"][number]> = [];
  const phraseRules: Array<Grammar["phraseRules"][number]> = [];
  for (const family of families) { lexicalPorts.push(...family.lexicalPorts); phraseRules.push(...family.phraseRules); }
  const declarations={lexicalPorts,phraseRules};
  function audit(){
    assertOriginalLexicalSources(lexicalPorts);
    if(new Set(lexicalPorts).size!==lexicalPorts.length)throw TypeError("Duplicate original lexical port owner");
    return compileBoundedGrammar(declarations,{requireLexicalWork:true});
  }
  // Stock and custom declarations are trusted in the clinical runtime.
  // Only authoring and explicit proof requests need the global certificate.
  let checked=authoring?audit():undefined;
  const grammar=checked??compileGrammar(declarations,"runtime");
  return (context: CompositionSourceContext,withProof=false) => {
    const facts=originalReceipts(lexicalPorts,context);
    // Audit runs are indivisible: a caller cannot remove a legitimate
    // competing reading from the proof while keeping it in this parse.
    const sourceCertificate=withProof?(checked??=audit()).sourceCertificate(context.limit,facts,context.tokens,context):undefined;
    return {...grammar.parse(context.limit,facts,roots,context.tokens,context),sourceCertificate};
  };
}
/** The published grammar and every explicitly registered language share this
 * compile/admit/realize path. Catalog identity is the revision contract; a warm
 * parse never serializes/checksums/freezes/enumerates configuration content. */
/** Explicit authoring entry. Reject invalid declarations before use. */
export function install(declarations:readonly GrammarFamily[],roots?:Grammar["lexicalPorts"],
  getExtensions?:(locale:string)=>readonly GrammarFamily[]){
  return installation(true,declarations,roots,getExtensions);
}
function installation(authoring:boolean,declarations:readonly GrammarFamily[],roots?:Grammar["lexicalPorts"],
  getExtensions?:(locale:string)=>readonly GrammarFamily[]){
  let base:ReturnType<typeof compileInstallation>|undefined;
  const stock=()=>base??=compileInstallation(authoring,declarations,roots);
  if(authoring)stock();
  const configured=declarations.some(f=>f.configured);
  const expose=(select:ReturnType<typeof stock>)=>Object.assign((ctx:CompositionSourceContext)=>select(ctx),{
    withSourceCertificate:(ctx:CompositionSourceContext)=>select(ctx,true)});
  if(!configured&&!getExtensions)return expose(stock());
  type Cache={byCatalog:WeakMap<object,Cache>;parse?:ReturnType<typeof stock>};
  const absent={},newCache=():Cache=>({byCatalog:new WeakMap()});
  const useLocale=!!getExtensions||declarations.some(f=>f.configured?.byLocale);
  type Env={all:readonly GrammarFamily[];keys:readonly(keyof ParseOptions)[];root:Cache};
  const envs=new Map<string,Env>();let revision=providerRevision;
  return expose((ctx:CompositionSourceContext,withProof=false)=>{
    if(revision!==providerRevision){revision=providerRevision;envs.clear();}
    const opts=ctx.options,locale=useLocale?resolvedMedicationSourceLocale(ctx.state.input,opts):"";
    let env=envs.get(locale);
    if(!env){
      const extra=getExtensions?.(locale),all=extra?.length?[...declarations,...extra]:declarations;
      const keys=new Set<keyof ParseOptions>();for(const f of all)for(const key of f.configured?.catalogKeys??[])keys.add(key);
      env={all,keys:[...keys],root:newCache()};envs.set(locale,env);
    }
    let cursor=env.root;
    for(const key of env.keys){
      const id=opts?.[key]??absent;
      let next=cursor.byCatalog.get(id as object);if(!next){next=newCache();cursor.byCatalog.set(id as object,next);}cursor=next;
    }
    if(!cursor.parse){
      const resolved=useLocale?{...opts,locale}:opts??{};
      let changed=env.all!==declarations;
      const families=env.all.map(f=>{
        const output=configuredFamily(f,resolved);if(output!==f)changed=true;return output;
      });
      cursor.parse=changed?compileInstallation(authoring,families,roots):stock();
    }
    const effectiveCtx=useLocale&&opts?.locale!==locale?{...ctx,options:{...opts,locale}}:ctx;
    return cursor.parse(effectiveCtx,withProof);
  });
}
export const recognize=installation(false,families,[completedUtterance],medicationGrammarFamilies);
