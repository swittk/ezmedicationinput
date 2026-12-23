import type {Port} from "./kernel";
type P=Port<any,any>;
type Mode="prefix"|"enclosedPrefix"|"through"|"exact";
export interface Region {readonly boundary:P;readonly enclosures:readonly P[]}
export interface RegionTest {readonly region:Region;readonly mode:Mode}
const tests=new WeakSet<object>();
export function sourceRegion(boundary:P,...enclosures:P[]){
 const region=Object.freeze({boundary,enclosures:Object.freeze(enclosures.slice())});
 function make(mode:Mode){const t=Object.freeze({region,mode});tests.add(t);return t;}
 return Object.freeze({prefix:make("prefix"),enclosedPrefix:make("enclosedPrefix"),through:make("through"),exact:make("exact")});
}
export function genuineRegion(t:RegionTest){return tests.has(t);}
type Extent={i:number;j:number};
/** Create one properly nested source forest. There can be many genuine
 * closures at one coordinate, but exactly one *ongoing* region outside
 * them. The registered intervals, not guessed words, determine both. */
export function compileRegions(regions:Set<Region>,bounds:Map<P,Int32Array>,covered:Map<P,Extent[]>,limit:number){
 const data=new Map<Region,{lo:Int32Array;hi:Int32Array;inside:Uint8Array;boundary:Int32Array;exact:Map<number,Set<number>>}>();
 for(const r of regions){const exact=new Map<number,Set<number>>(),iv:Extent[]=[];
  for(const p of r.enclosures)for(const e of covered.get(p)??[]){let ends=exact.get(e.i);if(!ends)exact.set(e.i,ends=new Set());
   if(!ends.has(e.j)){ends.add(e.j);iv.push(e);}}
  iv.sort((a,b)=>a.i-b.i||b.j-a.j);const stack:Extent[]=[],lo=new Int32Array(limit+1),hi=new Int32Array(limit+1),nested=new Uint8Array(limit+1),boundary=new Int32Array(limit+1),allHard=bounds.get(r.boundary)!;
  let k=0,lastHard=0;for(let x=0;x<=limit;x++){
   // A stop in a closed daughter does not reset the exterior subject.
   // Scoped grammar may consume that same genuine token *inside* its group.
   if(x&&allHard[x]===x&&!stack.length)lastHard=x;boundary[x]=lastHard;
   while(stack.length&&stack[stack.length-1].j<=x)stack.pop();
   const inside=stack[stack.length-1];nested[x]=inside?1:0;lo[x]=inside?.i??0;hi[x]=inside?.j??limit;
   while(k<iv.length&&iv[k].i===x){if(stack.length&&iv[k].j>stack[stack.length-1].j)throw TypeError("Crossed original lexical enclosure declarations");stack.push(iv[k++]);}
  }data.set(r,{lo,hi,inside:nested,boundary,exact});
 }
 return (q:RegionTest,start:number,end:number)=>{const d=data.get(q.region)!,hard=d.boundary[end];
   if(start<hard||start<d.lo[end]||end>d.hi[start]||q.mode==="enclosedPrefix"&&!d.inside[end])return false;
   const exact=d.exact.get(start)?.has(end)??false;
   return q.mode==="exact"?exact:start===Math.max(hard,d.lo[end])||q.mode==="through"&&exact;
 };
}
