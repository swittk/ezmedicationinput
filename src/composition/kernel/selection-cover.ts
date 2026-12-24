import type {Domain,Layout} from "../shape";
/** Bounded coverage of an authenticated coded selection. A row denotes a
 * finite set in one named partition. Distinct partitions are not evidence
 * of disjointness unless both belong to the same exclusive universe. */
type Row={readonly partition:string;readonly members:readonly string[];readonly exclusive?:string};
export type CoverResult="contains"|"disjoint"|"unresolved";
export interface SelectionCover {readonly type:"selection-cover"}
type Entry={readonly partition:string;readonly members:ReadonlySet<string>;readonly exclusive?:string};
type State={readonly catalog:Map<string,Entry>;readonly maxMembers:number};
const tables=new WeakMap<SelectionCover,State>(),observed=new WeakSet<Domain>(),originalKeys=new WeakMap<object,string>();
export function selectionCover(rows:Iterable<readonly [string,Row]>):SelectionCover{
 const catalog=new Map<string,Entry>();let maxMembers=0;
 for(const [key,row]of rows){
  const members=new Set(row.members);
  if(!row.partition||!members.size)throw TypeError("Empty finite selection");
  const old=catalog.get(key);if(old&&(old.partition!==row.partition||old.members.size!==members.size||Array.from(members).some(x=>!old.members.has(x))||old.exclusive!==row.exclusive))throw TypeError("Conflicting coded selection");
  catalog.set(key,{partition:row.partition,exclusive:row.exclusive,members});maxMembers=Math.max(maxMembers,members.size);
 }const plan=Object.freeze({type:"selection-cover" as const});tables.set(plan,{catalog,maxMembers});return plan;
}
export function registerSelectionValue(domain:Domain,atom:object,key:string){
 if(observed.has(domain))originalKeys.set(atom,key);
}
export type CoverTest={readonly member:string;readonly selector:string;readonly table:SelectionCover;readonly result:CoverResult;readonly qualifiers?:readonly (readonly [string,string])[]};
export function compileCoverTest(left:Layout,right:Layout,s:CoverTest){
 const d=left[s.member],t=tables.get(s.table),result=s.result,m=s.member,k=s.selector;
 if(!t||d?.kind!=="scalar"||d.type!=="string"||d!==right[k]||["contains","disjoint","unresolved"].indexOf(result)<0)
  throw TypeError("Selection coverage requires one authenticated categorical domain");
 const qualifiers=Object.freeze((s.qualifiers??[]).map(([a,b])=>{
  const f=left[a];if(!f||f!==right[b]||(f.kind!=="finite"&&f.kind!=="scalar"))throw TypeError("Selection qualifier needs one authenticated categorical domain");
  return Object.freeze([a,b] as const);
 }));
 observed.add(d);
 function inclusion(left:Record<string,unknown>,right:Record<string,unknown>):CoverResult {
  const a=left[m] as object|undefined,b=right[k] as object|undefined;
  if(a&&a===b)return "contains";
  const ka=a&&originalKeys.get(a),kb=b&&originalKeys.get(b);
  const x=ka!==undefined?t!.catalog.get(ka):undefined,y=kb!==undefined?t!.catalog.get(kb):undefined;
  if(!x||!y)return "unresolved";
  if(x.partition!==y.partition)return x.exclusive&&x.exclusive===y.exclusive?"disjoint":"unresolved";
  let common=0;for(const n of x.members)if(y.members.has(n))common++;
  return common===x.members.size?"contains":common===0?"disjoint":"unresolved";
 }
 // A selector may additionally constrain independently authenticated categorical
 // dimensions. An absent selector dimension is not a restriction; an unfilled
 // recipient dimension cannot establish equality OR difference. One definite
 // disjoint dimension decides the intersection, regardless of other unknowns.
 return {steps:8+t.maxMembers+4*qualifiers.length,accept:(left:Record<string,unknown>,right:Record<string,unknown>)=>{
  let missing=false;for(const [a,b] of qualifiers){
   if(right[b]==null)continue;if(left[a]==null)missing=true;else if(left[a]!==right[b])return result==="disjoint";
  }
  const base=inclusion(left,right);return result===(missing&&base==="contains"?"unresolved":base);
 }};
}
