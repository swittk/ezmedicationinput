import type {Port} from "./kernel";
type P=Port<any,any>;
type Mode="suffix"|"prefix"|"enclosedPrefix"|"through"|"exact";
export interface Region {readonly following?:true;readonly boundary:P;readonly enclosures:readonly P[];readonly starts:readonly P[];readonly startsAfter:readonly P[];readonly ends:readonly P[];readonly endFences:readonly object[]}
export interface RegionTest {readonly region:Region;readonly mode:Mode}
const tests=new WeakSet<object>();
export function sourceRegion(boundary:P,...enclosures:P[]){
 return registeredRegion(boundary,enclosures,[],[],[]);
}
function registeredRegion(boundary:P,enclosures:readonly P[],starts:readonly P[],ends:readonly P[],after:readonly P[]){
 const region=Object.freeze({boundary,enclosures:Object.freeze(enclosures.slice()),starts:Object.freeze(starts.slice()),startsAfter:Object.freeze(after.slice()),ends:Object.freeze(ends.slice()),endFences:Object.freeze(ends.map(()=>Object.freeze({})))});
 function make(mode:Mode,following=false){const actual=following?Object.freeze({...region,following:true as const,ends:Object.freeze([]),endFences:Object.freeze([])}):region;const t=Object.freeze({region:actual,mode});tests.add(t);return t;}
 return Object.freeze({withStarts:(...more:P[])=>registeredRegion(boundary,enclosures,[...starts,...more],ends,after),withStartsAfter:(...more:P[])=>registeredRegion(boundary,enclosures,starts,ends,[...after,...more]),withEnds:(...more:P[])=>registeredRegion(boundary,enclosures,starts,[...ends,...more],after),suffix:make("suffix"),followingSuffix:make("suffix",true),prefix:make("prefix"),enclosedPrefix:make("enclosedPrefix"),through:make("through"),exact:make("exact")});
}
export function genuineRegion(t:RegionTest){return tests.has(t);}
type Extent={i:number;j:number};
/** Create one properly nested source forest. There can be many genuine
 * closures at one coordinate, but exactly one *ongoing* region outside
 * them. The registered intervals, not guessed words, determine both. */
type Domain={lo:Int32Array;hi:Int32Array;inside:Uint8Array;boundary:Int32Array;exact:Map<number,Set<number>>};
/** Identical original geometry in either orientation. Suffixes end at
 * the next hard delimiter's *start*, not after consuming that delimiter. */
function domains(ivals:readonly Extent[],hardEnds:readonly number[]|Int32Array,limit:number,markedStarts?:Uint8Array,completedOpeners?:Uint8Array):Domain{
 const exact=new Map<number,Set<number>>(),iv:Extent[]=[];
 for(const e of ivals){let ends=exact.get(e.i);if(!ends)exact.set(e.i,ends=new Set());
   if(!ends.has(e.j)){ends.add(e.j);iv.push(e);}}
 iv.sort((a,b)=>a.i-b.i||b.j-a.j);const stack:Extent[]=[],lo=new Int32Array(limit+1),hi=new Int32Array(limit+1),nested=new Uint8Array(limit+1),boundary=new Int32Array(limit+1);
 // A real opener nominates this stack frame only. Closing an enclosure
 // restores its parent start; no outer prefix can multiply by inner headings.
 const origins:number[]=[0];
 let k=0,lastHard=0;for(let x=0;x<=limit;x++){
   if(x&&hardEnds[x]===x&&!stack.length)lastHard=x;boundary[x]=lastHard;
   while(stack.length&&stack[stack.length-1].j<=x){stack.pop();origins.pop();}
   const inside=stack[stack.length-1];nested[x]=inside?1:0;lo[x]=Math.max(inside?.i??0,origins[origins.length-1]);hi[x]=inside?.j??limit;
   // A marker that just ended belongs to the enclosing context, before any
   // fresh enclosure opening on its next operand. It must survive that box.
   if(completedOpeners?.[x])origins[origins.length-1]=x;
   while(k<iv.length&&iv[k].i===x){if(stack.length&&iv[k].j>stack[stack.length-1].j)throw TypeError("Crossed original lexical enclosure declarations");stack.push(iv[k++]);origins.push(x);}
   if(markedStarts?.[x])origins[origins.length-1]=x;
 }return {lo,hi,inside:nested,boundary,exact};
}
export function compileRegions(regions:Set<Region>,bounds:Map<P,Int32Array>,covered:Map<P,Extent[]>,limit:number,
 hardEvidence:Map<P,Extent[]>=new Map(),suffixes:Set<Region>=new Set(),endSource:ReadonlyMap<P,Uint8Array>=new Map()){
 const nextSeam=new Map<Region,Int32Array>();
 const data=new Map<Region,Domain>(),reverse=new Map<Region,Domain>(),offered=new Map<Region,Domain[]>();
 for(const r of regions){const intervals:Extent[]=[];
   for(const p of r.enclosures)for(const e of covered.get(p)??[])intervals.push(e);
   let marked:Uint8Array|undefined,after:Uint8Array|undefined;if(r.starts.length){marked=new Uint8Array(limit+1);for(const p of r.starts)for(const e of covered.get(p)??[])marked[e.i]=1;}
   if(r.startsAfter.length){after=new Uint8Array(limit+1);for(const p of r.startsAfter)for(const e of covered.get(p)??[])after[e.j]=1;}
   data.set(r,domains(intervals,bounds.get(r.boundary)!,limit,marked,after));
   if(suffixes.has(r)){
    if(r.following){const at=new Int32Array(limit+1);at.fill(-1);
     for(const e of hardEvidence.get(r.boundary)??[]){if(e.j!==e.i+1)throw TypeError("Following domain requires a unit lexical seam");at[e.i]=e.i;}
     let nearest=-1;for(let i=limit-1;i>=0;--i){if(at[i]>=0)nearest=i;at[i]=nearest;}nextSeam.set(r,at);}
    const revHard=new Int32Array(limit+1);
    for(const e of hardEvidence.get(r.boundary)??[]){const end=limit-e.i;revHard[end]=end;}
    const inv=intervals.map(e=>({i:limit-e.j,j:limit-e.i}));reverse.set(r,domains(inv,revHard,limit));
    // The optional nearest overt site and the full original domain coexist.
    // A fixed start gets at most one from each overlay, independent of the
    // number of nested boxes, marked sites, or signal derivations.
    // Keep claim classes independent: a nearer auxiliary cue must not
    // erase the genuine next external command witnessed by a different rule.
    for(const p of r.ends){const hits=endSource.get(p);if(!hits)continue;
      const marked=new Uint8Array(limit+1);let any=false;for(let i=0;i<limit;i++)if(hits[i]){marked[limit-i]=1;any=true;}
      if(any){let ds=offered.get(r);if(!ds)offered.set(r,ds=[]);ds.push(domains(inv,revHard,limit,marked));}}

   }
 }
 return(q:RegionTest,start:number,end:number)=>{const suffix=q.mode==="suffix",d=(suffix?reverse:data).get(q.region)!;
   function admits(d:Domain,start:number,end:number){const hard=d.boundary[end];if(start<hard||start<d.lo[end]||end>d.hi[start]||q.mode==="enclosedPrefix"&&!d.inside[end])return false;
   const exact=d.exact.get(start)?.has(end)??false;
   return q.mode==="exact"?exact:start===Math.max(hard,d.lo[end])||q.mode==="through"&&exact;}
   if(q.region.following){const seam=nextSeam.get(q.region)![start];return seam>start && seam+1<end &&
    admits(d,limit-seam,limit-start) && admits(d,limit-end,limit-seam-1);}
   if(suffix){const i=limit-end;end=limit-start;start=i;}
   return admits(d,start,end)||!!(suffix&&offered.get(q.region)?.some(x=>admits(x,start,end)));
 };
}
