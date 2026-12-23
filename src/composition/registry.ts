import {catalogSnapshot} from "./catalog-snapshot";
import {issuedIn} from "./original-source";
import {compileBoundedGrammar} from "./bounded";
import type {Grammar,Lexeme} from "./kernel";
import type {CompositionSourceContext} from "./source-context";
import type {GrammarFamily} from "./family";
import {certifiedDivisionGrammar} from "./grammar/quantity-division/certified";
import {certifiedDirectiveGrammar} from "./grammar/directive-scope/certified";
import {measuredActionGrammar} from "./grammar/action/certified";
import {certifiedTemporalGrammar} from "./grammar/temporal/certified";
import {certifiedProductGrammar} from "./grammar/preparation/certified";
import {certifiedCoordinationGrammar} from "./grammar/coordination/certified";
import {connectiveGrammar} from "./grammar/program/markers";
import {completionGrammar,completedUtterance} from "./grammar/program/completion";
export type {GrammarFamily} from "./family";

// One installed grammar. A family without a proven composition contract
// remains uninstalled; it is never tried as a fallback on unsupported input.
export const families: readonly GrammarFamily[] = [measuredActionGrammar,certifiedTemporalGrammar,certifiedDivisionGrammar,certifiedDirectiveGrammar,connectiveGrammar,certifiedProductGrammar,certifiedCoordinationGrammar,completionGrammar];
function compileInstallation(families: readonly GrammarFamily[], roots?:Grammar["lexicalPorts"]) {
  const lexicalPorts: Array<Grammar["lexicalPorts"][number]> = [];
  const phraseRules: Array<Grammar["phraseRules"][number]> = [];
  for (const family of families) { lexicalPorts.push(...family.lexicalPorts); phraseRules.push(...family.phraseRules); }
  const grammar = compileBoundedGrammar({lexicalPorts, phraseRules});
  const providers = families.map(family => ({
    producer: family.lexicalReceipts, ports: new Set(family.lexicalPorts)
  }));
  return (context: CompositionSourceContext) => {
    const facts: Lexeme<any>[] = [];
    const scopes=new Map<object,CompositionSourceContext>();
    // Only the installed original provider issues facts. Another family's
    // output port being valid for the union grammar grants no authority here.
    for (const {producer,ports} of providers) {
      const scope={...context};scopes.set(producer,scope);
      for(const receipt of producer(scope)){
        if(!ports.has(receipt.port))throw TypeError("Undeclared provider output port: "+receipt.port.id);
        if(!issuedIn(receipt,scope))throw TypeError("Unissued original lexical reading: "+receipt.port.id);
        facts.push({...receipt,producer});
      }
    }
    return grammar.parse(context.limit, facts, roots, context.tokens,undefined,scopes);
  };
}
/** One compiled registry per combination of actual terminology sources. The
 * weak keys are catalog objects, never the input SIG or emitted values. */
export function install(declarations:readonly GrammarFamily[], roots?:Grammar["lexicalPorts"]){
  const stock=compileInstallation(declarations,roots);
  const configured=declarations.filter(f=>f.configured);
  if(!configured.length)return stock;
  type Cache={byCatalog:WeakMap<object,Cache>;parse?:typeof stock};
  const root:Cache={byCatalog:new WeakMap()},absent={};
  return (ctx:CompositionSourceContext)=>{
    const opts=ctx.options;
    if(!opts)return stock(ctx);
    let cursor=root,resolved:typeof opts|undefined;
    for(const family of configured)for(const key of family.configured!.catalogKeys){
      const ref=opts[key];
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
    if(!resolved)return stock(ctx);
    if(!cursor.parse)cursor.parse=compileInstallation(declarations.map(f=>
      f.configured?.catalogKeys.some(key=>opts[key]!==undefined)?f.configured.using(resolved!):f),roots);
    return cursor.parse({...ctx,options:resolved});
  };
}
export const recognize = install(families,[completedUtterance]);
