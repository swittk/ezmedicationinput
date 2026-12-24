import type {Port,RegisteredRule,Selected} from "../kernel";
import type {Literal} from "../shape";
type P=Port<any,any>;
/** The same original row must be issued from both physical directions.
 * A boxed port honors authored grouping; uncited coordinate coincidences are never boxes. */
export interface PhysicalBoxes {readonly opening:P;readonly closing:P}
const authenticBoxes=new WeakSet<object>();
export function physicalBoxes(opening:P,closing:P):PhysicalBoxes{
 const v=Object.freeze({opening,closing});authenticBoxes.add(v);return v;
}
export function originalBoxes(v:PhysicalBoxes){return authenticBoxes.has(v);}
export const boxedUnions=new WeakMap<RegisteredRule,PhysicalBoxes>();
export interface BoxReceipt{readonly start:number;readonly end:number;readonly row:object}
export function boxedDomain(n:number,opens:readonly BoxReceipt[],closes:readonly BoxReceipt[]){
 const ends=new Map<number,BoxReceipt>();for(const c of closes)ends.set(c.end,c);
 const next=new Int32Array(n+1);let size=0;for(const o of opens){const c=ends.get(o.end);
  if(!c||o.row!==c.row||o.start!==c.start)continue;next[o.start]=o.end;size++;}
 const lo=new Int32Array(n+1),hi=new Int32Array(n+1),parents:number[]=[],intervals:{start:number;end:number}[]=[];let nested=false;
 for(let at=0;at<=n;at++){while(parents.length&&next[parents[parents.length-1]]<=at)parents.pop();
  const enclosing=parents.length?parents[parents.length-1]:-1;
  lo[at]=Math.max(0,enclosing);hi[at]=enclosing<0?n:next[enclosing];
  if(next[at]){intervals.push({start:at,end:next[at]});if(enclosing>=0)nested=true;if(next[at]>hi[at])throw TypeError("Crossed original lexical enclosure rows");parents.push(at);}
 }
 // Across all proper domains each physical token is in its innermost
 // ribbon once; each completed child adds one step to its parent.
 function ribbons(){const root:number[]=[0],out:number[][]=[root],active:{end:number;points:number[]}[]=[{end:n,points:root}];
  for(let i=0;i<n;i++){if(next[i]){const points=[i];out.push(points);active.push({end:next[i],points});}
   active[active.length-1].points.push(i+1);while(active.length>1&&active[active.length-1].end===i+1){active.pop();active[active.length-1].points.push(i+1);}
  }return out;
 }
 // Both directions cite the same source row above. A lone / foreign
 // apparent closing at an identical coordinate is not a real seam.
 const edgeAt=(point:number)=>{const c=ends.get(point);return !!next[point]||!!c&&next[c.start]===point;};
 return {size,intervals,nested,ribbons,edgeAt,admits:(s:number,e:number)=>e<=hi[s]&&s>=lo[e]};
}
export interface PairedRelation{boxes:PhysicalBoxes;stem:P;link:P;reverse:P;stemKey:string;value:Literal;realize:(path:readonly {marker:boolean;selected:Selected<any>}[])=>unknown}
export const pairedRelations=new WeakMap<RegisteredRule,PairedRelation>();
/** Original source pair queries run only after their original stem and
 * connective deductions. A producer belongs to exactly one stratum. */
export function pairedStrata(rules:readonly RegisteredRule[]){
 const probes=rules.filter(r=>pairedRelations.has(r)),producers=new Map<P,RegisteredRule[]>();
 for(const r of rules){let p=producers.get(r.out);if(!p)producers.set(r.out,p=[]);p.push(r);}
 const deps=new Map<RegisteredRule,Set<RegisteredRule>>();for(const r of probes){const q=pairedRelations.get(r)!;
  const todo=[q.stem,q.link],seen=new Set<P>(),d=new Set<RegisteredRule>();while(todo.length){const p=todo.pop()!;if(seen.has(p))continue;seen.add(p);for(const v of producers.get(p)??[]){d.add(v);if(v.kind==="binary")todo.push(v.left,v.right);else todo.push(v.input);}}deps.set(r,d);}
 const levels=new Map<RegisteredRule,number>(),stack=new Set<RegisteredRule>();
 function level(r:RegisteredRule){const old=levels.get(r);if(old!==undefined)return old;if(stack.has(r))throw TypeError("Cyclic registered paired demand at "+r.id);
  stack.add(r);let d=0;for(const v of deps.get(r)!)if(pairedRelations.has(v))d=Math.max(d,level(v)+1);stack.delete(r);levels.set(r,d);return d;}
 let last=0;for(const r of probes)last=Math.max(last,1+level(r));
 const stages=Array.from({length:last+1},()=>({rules:new Set<RegisteredRule>(),build:[] as RegisteredRule[],demands:new Set<P>()})),early=new Map<RegisteredRule,number>();
 for(const r of probes){const d=level(r),q=pairedRelations.get(r)!;stages[d].build.push(r);stages[d].demands.add(q.stem);stages[d].demands.add(q.link);for(const v of deps.get(r)!)early.set(v,Math.min(early.get(v)??last,d));}
 for(const r of rules)stages[early.get(r)??last].rules.add(r);return stages;
}
