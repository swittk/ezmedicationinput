/** One installed finite-support relation drives admission and the posting
 * index. Count only masks that actually occur at an adjacent source split;
 * absent role combinations are neither enumerated nor materialized. */
export const disjointUnions=new WeakMap<object,readonly string[]>();
type Bits=string;
function maskOf(keys:readonly string[],facet:Record<string,unknown>):Bits{
 let mask="",nonempty=false;for(const k of keys){const on=facet[k]===true;nonempty=nonempty||on;mask+=on?"1":"0";}return nonempty?mask:"";
}
function compatible(a:Bits,b:Bits):boolean{if(!a||!b)return false;for(let i=0;i<a.length;i++)if(a[i]==="1"&&b[i]==="1")return false;return true;}
export function unionValue(keys:readonly string[],a:Record<string,unknown>,b:Record<string,unknown>){
 const left=maskOf(keys,a),right=maskOf(keys,b);if(!compatible(left,right))return;
 const out:Record<string,boolean>={};for(let i=0;i<keys.length;i++)out[keys[i]]=left[i]==="1"||right[i]==="1";return out;
}
export class DisjointPosting<T>{
 private readonly groups=new Map<Bits,T[]>();private readonly accepted=new Map<Bits,T[][]>();
 constructor(private readonly keys:readonly string[]){}
 add(facet:Record<string,unknown>,value:T){const mask=maskOf(this.keys,facet);if(!mask)return;
   let group=this.groups.get(mask);if(!group){this.groups.set(mask,group=[]);this.accepted.clear();}group.push(value);
 }
 *candidates(facet:Record<string,unknown>,metrics:{supportSetComparisons:number}):IterableIterator<T>{
   const right=maskOf(this.keys,facet);if(!right)return;
   let list=this.accepted.get(right);if(!list){list=[];for(const [left,group] of this.groups){metrics.supportSetComparisons++;
     if(compatible(left,right))list.push(group);}this.accepted.set(right,list);}
   for(const group of list)yield* group;
 }
}
