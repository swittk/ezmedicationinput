import {compareSelectedSources} from "./proof-order";
/** Fixed-width, positive source edges allow an exact interval to be queried
 * without walking the whole lattice per nested/overlapping scope. Finite
 * width is proved by the producer compiler; there is no per-input clipping.
 * No grammatical family or lexical vocabulary is visible here. */
export interface InputArc<A>{from:number;to:number;marker:boolean;value:A;score:number;declaredCoverage?:number}
interface V<A>{readonly key:number;readonly at:number;readonly incoming:E<A>[];readonly outgoing:E<A>[]}
interface E<A>{from:V<A>;to:V<A>;a:InputArc<A>}
interface Path<A>{score:number;declaredCoverage:number;edge?:E<A>;other?:Path<A>}
type Best<A>=[Path<A>|undefined,Path<A>|undefined];
interface Cut<A>{split:number;left?:Cut<A>;right?:Cut<A>;bridges:{edge:E<A>;before:Map<V<A>,Best<A>>;after:Map<V<A>,Best<A>>}[]}
export function seamIndex<A>(input:Iterable<InputArc<A>>,stable:(a:A,b:A)=>number){
 const vs=new Map<number,V<A>>(),edges:E<A>[]=[];let crossVisits=0,indexedStates=0;
 const node=(at:number,atEnd:boolean)=>{const k=at*2+ +atEnd;let v=vs.get(k);if(!v)vs.set(k,v={at,key:k,incoming:[],outgoing:[]});return v;};
 for(const a of input){if(!Number.isSafeInteger(a.from)||!Number.isSafeInteger(a.to)||a.from<0||a.to<=a.from||!Number.isFinite(a.score))throw TypeError("Series requires positive original edges and finite score");
   const from=node(a.from,a.marker),to=node(a.to,!a.marker),e={from,to,a};edges.push(e);from.outgoing.push(e);to.incoming.push(e);}
 // Stable ordering is by actual endpoints & original chart preference,
 // never insertion order, and affects only selection among tied proofs.
 const sorted=[...vs.values()].sort((a,b)=>a.key-b.key);
 const cmp=(a:E<A>,b:E<A>)=>a.from.key-b.from.key||a.to.key-b.to.key||stable(a.a.value,b.a.value);
 for(const v of sorted){v.incoming.sort(cmp);v.outgoing.sort(cmp);}
 function tree(rows:V<A>[],arcs:E<A>[]):Cut<A>|undefined{if(rows.length<2||!arcs.length)return;
   const mid=rows.length>>1,split=rows[mid].key,left=rows.slice(0,mid),right=rows.slice(mid),l:E<A>[]=[],r:E<A>[]=[],cross:E<A>[]=[];
   for(const e of arcs){if(e.to.key<split)l.push(e);else if(e.from.key>=split)r.push(e);else cross.push(e);}
   // A coextensive original may be a genuine second reading. Its best
   // incumbent represents this seam for selection; the factored source
   // relation retains every competing original edge separately.
   cross.sort(cmp);const before=new Map<V<A>,Map<V<A>,Best<A>>>(),after=new Map<V<A>,Map<V<A>,Best<A>>>();
   function side(v:V<A>,back:boolean){const cache=back?before:after;let old=cache.get(v);if(old)return old;const m=new Map<V<A>,Best<A>>();cache.set(v,m);
     m.set(v,[{score:0,declaredCoverage:0},undefined]);const cells=back?left:right,lo=cells[0].key,hi=cells[cells.length-1].key;
     for(let n=0;n<cells.length;n++){const src=cells[back?cells.length-1-n:n],hits=m.get(src);if(!hits)continue;
       for(const e of back?src.incoming:src.outgoing){crossVisits++;const dest=back?e.from:e.to;if(dest.key<lo||dest.key>hi)continue;
         let destBest=m.get(dest);if(!destBest)m.set(dest,destBest=[undefined,undefined]);
         for(let f=0;f<2;f++){const h=hits[f];if(!h)continue;const u=e.a.marker?1:f,score=h.score+e.a.score,declaredCoverage=h.declaredCoverage+(e.a.declaredCoverage??0);
           if(!destBest[u]||compareSelectedSources(declaredCoverage,destBest[u]!.declaredCoverage,score,destBest[u]!.score)<0)destBest[u]={score,declaredCoverage,edge:e,other:h};}
       }}
     indexedStates+=m.size;return m;
   }
   const bridges:Cut<A>["bridges"]=[];let prev:E<A>|undefined;for(const e of cross){
     if(prev?.from===e.from&&prev.to===e.to&&compareSelectedSources(prev.a.declaredCoverage??0,e.a.declaredCoverage??0,prev.a.score,e.a.score)<=0)continue;
     bridges.push({edge:e,before:side(e.from,true),after:side(e.to,false)});prev=e;
   }
   return {split,bridges,left:tree(left,l),right:tree(right,r)};
 }
 const top=tree(sorted,edges);
 return {nodes:sorted.length,arcs:edges.length,crossVisits,indexedStates,
   query(start:number,end:number,needsMarker=true){const a=vs.get(start*2),b=vs.get(end*2+1);if(!a||!b||start>=end)return;
     let cut=top;while(cut){if(b.key<cut.split){cut=cut.left;continue;}if(a.key>=cut.split){cut=cut.right;continue;}
       let best:{l:Path<A>;e:E<A>;r:Path<A>;score:number;declaredCoverage:number}|undefined;
       for(const {edge,before,after} of cut.bridges){const ls=before.get(a),rs=after.get(b);if(!ls||!rs)continue;
         for(let i=0;i<2;i++)for(let j=0;j<2;j++){const l=ls[i],r=rs[j];if(!l||!r||needsMarker&&!i&&!j&&!edge.a.marker)continue;
           const score=l.score+edge.a.score+r.score,declaredCoverage=l.declaredCoverage+(edge.a.declaredCoverage??0)+r.declaredCoverage;if(!best||compareSelectedSources(declaredCoverage,best.declaredCoverage,score,best.score)<0)best={l,e:edge,r,score,declaredCoverage};}}
       if(!best)return;
       const out=best;return {score:out.score,declaredCoverage:out.declaredCoverage,selected(){const d:InputArc<A>[]=[],tail:InputArc<A>[]=[];
         for(let x:Path<A>|undefined=out.l;x?.edge;x=x.other)d.push(x.edge.a);d.push(out.e.a);
         for(let x:Path<A>|undefined=out.r;x?.edge;x=x.other)tail.push(x.edge.a);
         for(let i=tail.length-1;i>=0;i--)d.push(tail[i]);return d;}};
     }return;
   }};
}

/** Exact fast route for disjoint original nominations with zero or one
 * licensed full derivation. The count saturates for an existence test only:
 * if more than one proof is possible, use the SAME full scored seam index.
 * No competing clinical reading or rank is discarded by the fast test. */
export function demandedSeams<A>(arcs:readonly InputArc<A>[],stable:(a:A,b:A)=>number,
 domain:{nested:boolean;intervals:readonly {start:number;end:number}[]}){
 if(domain.nested)return seamIndex(arcs,stable);
 const from=new Map<number,InputArc<A>[]>();let hasDeclared=false;for(const a of arcs){if(a.declaredCoverage)hasDeclared=true;let r=from.get(a.from);if(!r)from.set(a.from,r=[]);r.push(a);}
 type Result={score:number;declaredCoverage:number;selected():InputArc<A>[]};
 const unique=new Map<number,{end:number;value?:Result}>(),many=new Set<number>();let crossVisits=0,indexedStates=0;
 for(const {start,end} of domain.intervals){
  const size=4*(end-start+1),n=new Uint8Array(size),score=new Float64Array(size),declaredCoverage=hasDeclared?new Float64Array(size):undefined;
  const prior=new Map<number,{at:number;arc:InputArc<A>}>();n[0]=1;indexedStates++;
  for(let at=start;at<end;at++)for(const a of from.get(at)??[]){
   if(a.to>end)continue;const left=4*(at-start)+(a.marker?2:0),right=4*(a.to-start)+(a.marker?0:2);
   for(let seen=0;seen<=1;seen++){const l=left+seen;if(!n[l])continue;crossVisits++;
    const r=right+(a.marker?1:seen);if(!n[r])indexedStates++;
    if(!n[r]&&n[l]===1){prior.set(r,{at:l,arc:a});score[r]=score[l]+a.score;if(declaredCoverage)declaredCoverage[r]=declaredCoverage[l]+(a.declaredCoverage??0);}else prior.delete(r);
    n[r]=Math.min(2,n[r]+n[l]);
   }
  }
  const terminal=size-1;if(n[terminal]>1){many.add(start);continue;}
  let value:Result|undefined;if(n[terminal])value={score:score[terminal],declaredCoverage:declaredCoverage?.[terminal]??0,selected(){
    const path:InputArc<A>[]=[];for(let i=terminal;i;){const p=prior.get(i)!;path.push(p.arc);i=p.at;}return path.reverse();}};
  unique.set(start,{end,value});
 }
 const scored=many.size?seamIndex(arcs,stable):undefined;
 return {nodes:0,arcs:arcs.length,indexedStates:indexedStates+(scored?.indexedStates??0),crossVisits:crossVisits+(scored?.crossVisits??0),
  query(s:number,e:number){if(many.has(s))return scored!.query(s,e);const hit=unique.get(s);return hit?.end===e?hit.value:undefined;}};
}
