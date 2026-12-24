import type {Lexeme,Grammar} from "./kernel";
import {enclosureGeometrySource,indexUncoveredWords,uncoveredWordSource,opaqueCoverageSource,type VocabularyMatch} from "./vocabulary";
import {lexicalDeclaration,storedOriginal} from "./lexical-reading";
import {issueAdmittedMatch,sourceOccurrence} from "./original-source";
import type {CompositionSourceContext as Context} from "./source-context";

type Match=VocabularyMatch<Context["tokens"][number],unknown>;
type At=(input:Context["tokens"],point:number,c:Context)=>Match|readonly Match[]|undefined;
/** The only admission traversal for installed sources. Source constructors
 * fix the endpoint orientation, no family-defined emitter supplies rows. */
export function originalReceipts(ports:Grammar["lexicalPorts"],context:Context) {
 const result:Lexeme<any>[]=[];
 const gaps:typeof ports[number][]=[],needsGaps=ports.some(p=>{const d=lexicalDeclaration(p);return d&&uncoveredWordSource(d.v);});
 const covered=needsGaps?new Int32Array(context.limit+1):undefined;
 function scan(port:typeof ports[number],residual=false){
   const registered=lexicalDeclaration(port);
   if(!registered)throw TypeError("Missing original row declaration: "+port.id);
   if(!residual&&uncoveredWordSource(registered.v)){gaps.push(port);return;}
   const countReal=!residual&&!opaqueCoverageSource(registered.v)&&!enclosureGeometrySource(registered.v);
   const table=registered.v as typeof registered.v & {at:At},physical=registered.physical;
   const byEnd=table.perStart===null;
   const emit=(m:Match)=>{
     if(m.end>context.limit)return;
     const source=physical.source==="match"?m:physical.source==="first"?m.first:
       physical.source==="row.source"?storedOriginal(m.row):
       sourceOccurrence(context,port.id,m.start,m.end);
     const fact=issueAdmittedMatch(context,port,m,source);if(fact){result.push({...fact,producer:port});if(countReal&&covered){covered[m.start]++;covered[m.end]--;}}
   };
   for(let point=0;point<context.limit;point++){
     const found=table.at(context.tokens,byEnd?point+1:point,context);
     if(Array.isArray(found)){for(const match of found)emit(match);}
     else if(found)emit(found as Match);
   }
 }
 for(const p of ports)scan(p);
 for(const p of gaps){indexUncoveredWords(lexicalDeclaration(p)!.v,context.tokens,context.limit,context,ports,covered!);scan(p,true);}
 return result;
}
