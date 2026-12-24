import {wordWindowSteps,windowMatches,type WordWindow} from "../utils/lexical-window";
import {mappedLexical,lexicalDeclaration} from "./lexical-reading";
import {ownData,sourceWork,finiteCatalog,type Vocabulary} from "./vocabulary";
import {spellingWork,type LiteralSpelling} from "./lexical-spelling";
import type {Grammar} from "./kernel";
import type {Literal} from "./shape";
type Root="row"|"first"|"last"|"source";
type EV={row:unknown;first:unknown;last:unknown;source:object;tokens:readonly unknown[];start:number};
interface E {readonly rowPath?:readonly string[]; readonly cost:number;readonly evaluate:(e:EV)=>unknown}
const expressions=new WeakSet<object>(),reads=new WeakMap<object,{steps:number;selected:"projected"|"deferred";assignments:readonly (readonly [string,E])[]}>();
function express(cost:number,evaluate:(e:EV)=>unknown,rowPath?:readonly string[]):E{const x=Object.freeze({cost,evaluate,rowPath});expressions.add(x);return x;}
export const lexConst=(v:Literal):E=>{
 if(v!==null&&typeof v!=="number"&&typeof v!=="string"&&typeof v!=="boolean")throw TypeError("Literal must be primitive");
 return express(1,()=>v);
};
export function lexRead(root:Root,...path:string[]):E{
 if(["row","first","last","source"].indexOf(root)<0||path.some(k=>typeof k!=="string"))throw TypeError("Invalid original lexical field");
 const keys=Object.freeze(path.slice());return express(1+keys.length,e=>ownData(e[root],keys),root==="row"?keys:undefined);
}
export function lexWindow(plan:WordWindow):E{return express(wordWindowSteps(plan),e=>windowMatches(plan,e.tokens,e.start));}
function checked(x:E){if(!x||!expressions.has(x))throw TypeError("Unlicensed lexical expression");return x;}
/** An actual closed table may discriminate a finite position kind or assign
 * a stable grammar priority. No compiled callback can scan beyond the row. */
export function lexCase(x:E,rows:readonly (readonly [Literal,E])[],otherwise:E):E{
 checked(x);checked(otherwise);const cases=new Map<Literal,E>();let max=otherwise.cost;
 for(const [k,v] of rows){checked(v);if(cases.has(k))throw TypeError("Duplicate lexical case");cases.set(k,v);max=Math.max(max,v.cost);}
 return express(2+x.cost+max,e=>(cases.get(x.evaluate(e) as Literal)??otherwise).evaluate(e));
}
export interface SelectedEvidence<M,S>{readonly match:M;readonly source:S}
type Match<V>=V extends {at(...a:any[]):infer A}?NonNullable<A> extends readonly (infer E)[]?E:NonNullable<A>:never;
type Sel<M,S,R>=E|{readonly realize:(v:SelectedEvidence<M,S>)=>R};
export type LexicalFields<I>={readonly [K in keyof Required<I>]:E};
export function declaredLexical<V extends Vocabulary,I extends object,S extends object,R>(v:V,facet:LexicalFields<I>,selected:Sel<Match<V>,S,R>,physical?:{
 readonly source?:"first"|"match"|"row.source"|"occurrence";readonly spelling?:LiteralSpelling;readonly score?:number;readonly preference?:E;readonly where?:E;
}){
 // Snapshot the finite source equations at registration. Possible selected
 // callbacks never participate in eligibility, lookup, ranking, or packing.
 const assignments=Object.keys(facet).map(k=>[k,checked((facet as Record<string,E>)[k])] as const);
 const where=physical?.where&&checked(physical.where),score=physical?.score??0,pref=physical?.preference&&checked(physical.preference);if(!Number.isFinite(score))throw TypeError("Invalid fixed lexical score");
 const callback="realize" in selected?selected.realize:undefined,sel=callback?undefined:checked(selected as E);
 const reader=(match:Match<V>,_context:{tokens:readonly unknown[]},source:S)=>{
   const m=match as unknown as {row:unknown;first:unknown;last:unknown;start:number},e={row:m.row,first:m.first,last:m.last,source,tokens:_context.tokens,start:m.start};
   if(where){const accept=where.evaluate(e);if(typeof accept!=="boolean")throw TypeError("Lexical applicability must be a boolean");if(!accept)return;}
   const shell:Record<string,unknown>={};for(const [k,x] of assignments)shell[k]=x.evaluate(e);
   const preference=pref?.evaluate(e);if(preference!==undefined&&typeof preference!=="string")throw TypeError("Lexical tie preference must be a string");
   // Distinct readings may share spelling; one chosen reading has exactly
   // one clinical owner even when multiple real projections request it.
   let chosen=false,value:R;
   return {facet:shell as I,score,preference:preference as string|undefined,get value(){
    if(!chosen){value=callback?callback({match,source}):sel!.evaluate(e) as R;chosen=true;}return value;
   }};
 };
 reads.set(reader,{assignments,steps:3+assignments.reduce((n,a)=>n+a[1].cost,0)+(pref?.cost??0)+(where?.cost??0),selected:callback?"deferred":"projected"});
 return mappedLexical(v,reader,{source:physical?.source??"match",spelling:physical?.spelling});
}
/** Registration-authenticated local work: opaque callbacks never become chart
 * boundaries merely because the source happens to have a short spelling. */
export function declaredSourceWork(p:object):boolean{
 const d=lexicalDeclaration(p);return !!(d&&sourceWork(d.v)&&reads.has(d.read)&&!d.physical.accept);
}
const seenColumns=new WeakMap<object,Map<string,ReadonlySet<Literal>|null>>();
/** Only a direct scalar projection of the immutable table row has this closed
 * codomain. Token/occurrence projections and supplied mappers remain open. */
export function catalogColumn(p:object,k:string):ReadonlySet<Literal>|null{
 let cols=seenColumns.get(p);if(cols?.has(k))return cols.get(k)!;
 const d=lexicalDeclaration(p),path=d&&reads.get(d.read)?.assignments.find(a=>a[0]===k)?.[1].rowPath;
 const rows=path&&finiteCatalog(d!.v);if(!rows||!path)return null;
 if(!cols)seenColumns.set(p,cols=new Map());
 const out=new Set<Literal>();for(const row of rows){const v=ownData(row,path);
   if(v!==null&&typeof v!=="string"&&typeof v!=="number"&&typeof v!=="boolean"){cols.set(k,null);return null;}out.add(v as Literal);}
 cols.set(k,out);return out;
}
const catalogPairs=new WeakMap<object,Map<string,ReadonlyMap<Literal,ReadonlySet<Literal>>|null>>();
/** Two direct projections from the SAME immutable lexical row. Unknown
 * projections (including original tokens) supply no exclusion proof. */
export function catalogAllowsPair(p:object,a:string,u:Literal,b:string,v:Literal):boolean{
 const key=JSON.stringify([a,b]);let cols=catalogPairs.get(p);if(!cols)catalogPairs.set(p,cols=new Map());
 if(!cols.has(key)){
   const d=lexicalDeclaration(p),xs=d&&reads.get(d.read)?.assignments;
   const x=xs?.find(t=>t[0]===a)?.[1].rowPath,y=xs?.find(t=>t[0]===b)?.[1].rowPath;
   const rows=x&&y&&d&&finiteCatalog(d.v);
   if(!rows||!x||!y)cols.set(key,null);
   else{const pairs=new Map<Literal,Set<Literal>>();
    for(const row of rows){const k=ownData(row,x) as Literal,z=ownData(row,y) as Literal;
     let values=pairs.get(k);if(!values)pairs.set(k,values=new Set());values.add(z);}
    cols.set(key,pairs);}
 }
 const pairs=cols.get(key);return !pairs||!!pairs.get(u)?.has(v);
}
export function checkLexicalWork(g:Pick<Grammar,"lexicalPorts">){
 const ports=g.lexicalPorts.map(port=>{const d=lexicalDeclaration(port),work=d&&sourceWork(d.v),map=d&&reads.get(d.read),issues:string[]=[];
  if(!work)issues.push("no source-work proof: functional output cardinality does not bound recognition");
  if(!map)issues.push("arbitrary eager lexical row mapper (no original data projection)");
  if(d?.physical.accept)issues.push("arbitrary physical acceptance callback (local arguments do not bound its CPU)");
  return {id:port.id,issues,...(d?.physical.spelling?{physicalSpelling:{...spellingWork(d.physical.spelling),maxOverlap:(d.v.maxWidth??0)*(d.v.perStart??0),followingMultiplicity:d.v.perEnd}}:{}),...(work?{work}:{}),...(map?{activeProjectionSteps:map.steps,selected:map.selected}:{})};
 });
 return {supported:ports.every(p=>!p.issues.length),ports,
  scope:"Original immutable token records and compiled finite dictionaries. Excludes external tokenizer/catalog construction and selected clinical realization. String operations are charged by inspected bytes.",
  cost:"Per installed source: n*(setupUnitReads + maxPointReads) + L*(2*maxValidationReads + activeProjectionSteps + constant original-source bookkeeping); sum across installed sources. An uncovered-word source additionally charges 2 boundary postings per ordinary lexical occurrence and one schema check per installation. Physical spelling charges original bytes times finite token overlap plus literal row bytes for each emitted match; following gap/lookahead charges bytes times finite ending multiplicity."};
}
export function requireLexicalWork(g:Pick<Grammar,"lexicalPorts">){
 const w=checkLexicalWork(g);if(!w.supported)throw TypeError("Uncertified original lexical work:\n"+w.ports.filter(p=>p.issues.length).map(p=>p.id+": "+p.issues.join("; ")).join("\n"));return w;
}
