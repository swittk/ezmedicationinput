import {boxedDomain,type BoxReceipt,type PhysicalBoxes} from "./kernel/paired-rule";
import {sourceWork,isVocabulary} from "./vocabulary";
import {lexicalInputVerifier,type Grammar,type Lexeme,type Port} from "./kernel";
import {hasLexicalMapping} from "./lexical-reading";
import type {Literal} from "./shape";
type P=Port<any,any>;
export interface SourceGeometry {readonly tokens:number;readonly facts:number;coveredWidth(ports:ReadonlySet<P>):number;
 /** The finite facets this tape actually offers, by slot. Absent without any fact. */
 observed(p:P):ReadonlyMap<string,ReadonlySet<Literal>>|undefined;ribbons(box?:PhysicalBoxes):readonly (readonly number[])[];endpoints(p:P,f:ReadonlyMap<string,Literal>,start:boolean,to:Set<number>):void;reads(p:P,f:ReadonlyMap<string,Literal>):{width:number;start:number;end:number;total:number}}
type Group={finite:Map<string,Literal>;width:number;start:number;end:number;total:number;starts:Map<number,number>;ends:Map<number,number>};
/** Before any grammar joins: one pass over authentic original lexical facts.
 * Memorize observed finite facet tuples only, never combinations of histories.
 * A partial query sums disjoint tuple postings; it cannot hide a legal offer. */
export function originalIncidence(g:Grammar,n:number,entries:readonly Lexeme<any>[],tokens?:readonly unknown[],context?:object,issuers?:ReadonlyMap<object,object>):SourceGeometry{
 const verify=lexicalInputVerifier(new Set(g.lexicalPorts),n,tokens,context,issuers),groups=new Map<P,Map<string,Group>>(),boundedPairs=new Map<P,BoxReceipt[]>(),ribbonCache=new Map<PhysicalBoxes|undefined,number[][]>();
 if(!Number.isSafeInteger(n)||n<0)throw RangeError("Invalid original token count");
 for(const e of entries){const shape=verify(e);if(!shape)throw TypeError("Uncertified lexical port "+e.port.id);
   if(hasLexicalMapping(e.port)&&!issuers&&e.producer!==e.port)throw TypeError("Unlicensed source incidence issuer for "+e.port.id);
   if(isVocabulary(shape.lexical)&&sourceWork(shape.lexical)?.basis==="indexed-original-endpoints"&&e.vocabularyMatch){const row=(e.vocabularyMatch as {row:object}).row;if(row&&typeof row==="object"){
    let a=boundedPairs.get(e.port);if(!a)boundedPairs.set(e.port,a=[]);a.push({start:e.start,end:e.end,row});}}
   const kv:[string,Literal][]=[];for(const k of Object.keys(shape.layout)){const d=shape.layout[k];if(d.kind!=="finite")continue;
     const desc=Object.getOwnPropertyDescriptor(e.value,k);if(!desc||!("value" in desc)||d.values.indexOf(desc.value)<0)throw TypeError("Nonoriginal finite lexical facet "+k);kv.push([k,desc.value]);}
   let port=groups.get(e.port);if(!port)groups.set(e.port,port=new Map());const key=JSON.stringify(kv);let group=port.get(key);
   if(!group)port.set(key,group={finite:new Map(kv),width:0,start:0,end:0,total:0,starts:new Map(),ends:new Map()});
   const a=(group.starts.get(e.start)??0)+1,b=(group.ends.get(e.end)??0)+1;group.starts.set(e.start,a);group.ends.set(e.end,b);
   group.start=Math.max(group.start,a);group.end=Math.max(group.end,b);group.width=Math.max(group.width,e.end-e.start);group.total++;
 }
 function matches(v:Group,f:ReadonlyMap<string,Literal>){for(const [k,x] of f)if(v.finite.get(k)!==x)return false;return true;}
 const coverCache=new Map<string,number>(),portIds=new Map(g.lexicalPorts.map((p,i)=>[p,i]));
 function coveredWidth(ports:ReadonlySet<P>):number{
  const key=[...ports].map(p=>portIds.get(p)!).sort((a,b)=>a-b).join(","),old=coverCache.get(key);if(old!==undefined)return old;
  // Multiplicities from both ends of the same original facts cancel, even
  // for overlapping aliases. No span is expanded into all its inner tokens.
  const boundaries=new Float64Array(n+1);for(const p of ports){const gs=groups.get(p);if(!gs)continue;
   for(const v of gs.values()){for(const [x,m] of v.starts)boundaries[x]+=m;for(const [x,m] of v.ends)boundaries[x]-=m;}}
  let depth=0,width=0,max=0;for(let i=0;i<n;i++){depth+=boundaries[i];width=depth?width+1:0;max=Math.max(max,width);}
  coverCache.set(key,max);return max;
 }
 function observed(p:P){const row=groups.get(p);if(!row)return undefined;
  const slots=new Map<string,Set<Literal>>();for(const v of row.values())for(const [k,x] of v.finite){let seen=slots.get(k);if(!seen)slots.set(k,seen=new Set());seen.add(x);}
  return slots;}
 return {tokens:n,facts:entries.length,coveredWidth,observed,ribbons(box){let rows=ribbonCache.get(box);if(!rows){rows=box?boxedDomain(n,boundedPairs.get(box.opening)??[],boundedPairs.get(box.closing)??[]).ribbons():[Array.from({length:n+1},(_,i)=>i)];ribbonCache.set(box,rows);}
  return rows;},endpoints(p,f,start,to){const row=groups.get(p);if(row)for(const v of row.values()){
   if(!matches(v,f))continue;for(const n of (start?v.starts:v.ends).keys())to.add(n);
 }},reads(p,f){let width=0,start=0,end=0,total=0;const row=groups.get(p);
   if(row)for(const v of row.values()){let possible=true;for(const [k,x] of f)if(v.finite.get(k)!==x){possible=false;break;}if(!possible)continue;
     width=Math.max(width,v.width);start+=v.start;end+=v.end;total+=v.total;
   }return {width,start,end,total};}};
}
