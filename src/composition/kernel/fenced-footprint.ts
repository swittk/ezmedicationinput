/** Source endpoints of a finite-valence expression with at most one
 * actual oriented local boundary per derivation. A region emits one far
 * endpoint for a fixed near position. Its byte/token width may be unbounded.
 * Distinct proofs, surface interpretations and argument permutations do
 * not create additional physical endpoint choices. */
type Rectangle={near:number;far:number};
export interface Footprint {fixed:number; pivots:Map<object,Rectangle[]>}
export const physicalWidth=(width:number):Footprint=>({fixed:width,pivots:new Map()});
export const onePhysicalFence=(key:object):Footprint=>({fixed:0,pivots:new Map([[key,[{near:0,far:0}]]])});
function addRect(rs:Rectangle[],h:Rectangle){if(rs.some(x=>x.near>=h.near&&x.far>=h.far))return;
 for(let i=rs.length-1;i>=0;i--)if(rs[i].near<=h.near&&rs[i].far<=h.far)rs.splice(i,1);
 rs.push(h);
}
export function include(target:Footprint,p:Footprint){
 target.fixed=Math.max(target.fixed,p.fixed);
 for(const [k,hs] of p.pivots){let list=target.pivots.get(k);if(!list)target.pivots.set(k,list=[]);for(const h of hs)addRect(list,h);}
}
export function concatenate(near:Footprint,far:Footprint):Footprint|undefined{
 if((!near.fixed&&!near.pivots.size)||(!far.fixed&&!far.pivots.size))return physicalWidth(0);
 if(near.pivots.size&&far.pivots.size)return;
 const fixed=near.fixed&&far.fixed?near.fixed+far.fixed:0;
 if(!Number.isSafeInteger(fixed))return;const out=physicalWidth(fixed);
 for(const [k,hs] of near.pivots)out.pivots.set(k,hs.map(h=>({near:h.near,far:h.far+far.fixed})));
 for(const [k,hs] of far.pivots)out.pivots.set(k,hs.map(h=>({near:h.near+near.fixed,far:h.far})));
 for(const hs of out.pivots.values())for(const h of hs)if(!Number.isSafeInteger(h.near)||!Number.isSafeInteger(h.far))return;
 return out;
}
export function rectangleSize(rs:readonly Rectangle[]):number|undefined{
 let n=0,prior=-1;const sorted=[...rs].sort((a,b)=>a.near-b.near);
 for(const h of sorted){n+=(h.near-prior)*(h.far+1);prior=h.near;}
 return Number.isSafeInteger(n)?n:undefined;
}
