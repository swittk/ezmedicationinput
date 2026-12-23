/** One installed finite-support relation drives admission and the posting
 * index. Count only masks that actually occur at an adjacent source split;
 * absent role combinations are neither enumerated nor materialized. */
export const disjointUnions=new WeakMap<object,readonly string[]>();
/** Ordinary registered deductions may license their operands by one
 * installed disjoint union's input relation without constructing its output.
 * (e.g. an open coordination passes its chosen common adjunct onward.) */
export const supportLicenses=new WeakMap<object,object>();
export const indexedSupports=new WeakMap<object,readonly string[]>();
type Bits=string;
function maskOf(keys:readonly string[],facet:Record<string,unknown>):Bits{
 let mask="",nonempty=false;for(const k of keys){const on=facet[k]===true;nonempty=nonempty||on;mask+=on?"1":"0";}return nonempty?mask:"";
}
function compatible(a:Bits,b:Bits):boolean{if(!a||!b)return false;for(let i=0;i<a.length;i++)if(a[i]==="1"&&b[i]==="1")return false;return true;}
export function supportsDisjoint(keys:readonly string[],a:Record<string,unknown>,b:Record<string,unknown>){return compatible(maskOf(keys,a),maskOf(keys,b));}
export function unionValue(keys:readonly string[],a:Record<string,unknown>,b:Record<string,unknown>){
 const left=maskOf(keys,a),right=maskOf(keys,b);if(!compatible(left,right))return;
 const out:Record<string,boolean>={};for(let i=0;i<keys.length;i++)out[keys[i]]=left[i]==="1"||right[i]==="1";return out;
}
interface SupportIndexWork {supportSetComparisons:number;supportIndexWordReads:number}
/** Each class is one ACTUALLY occupied mask, numbered on arrival. The
 * inverse postings contain one bit/class for each observed role. A cold
 * query reads <= ceil(classes/32) words per occupied right role and can
 * reject a shared role without examining any group. Repeated queries reuse
 * only nonempty words. An append can introduce at most one new ordinal;
 * the per-right cursor never reconsiders prior ordinals, including within
 * an unfinished final word. For U observed left masks, R right masks, k
 * fields, postings need O(U*k) additions, cold bulk lookup O(R*k*ceil(U/32))
 * word reads; arbitrary interleaving can split a word <=32 times, still
 * O(R*k*U) word reads total. Emission visits only genuinely allowed rows. */
export class DisjointPosting<T>{
 private readonly ids=new Map<Bits,number>();private readonly groups:T[][]=[];
 private readonly byRole:(number[]|undefined)[]=[];
 private readonly accepted=new Map<Bits,{through:number;words:number[]}>();private common?:Bits;
 constructor(private readonly keys:readonly string[]){}
 add(facet:Record<string,unknown>,value:T){const mask=maskOf(this.keys,facet);if(!mask)return;
   let i=this.ids.get(mask);if(i===undefined){i=this.groups.length;this.ids.set(mask,i);this.groups.push([]);
     const wi=i>>>5,bit=1<<(i&31);let shared="";
     for(let k=0;k<mask.length;k++){shared+=mask[k]==="1"&&(this.common===undefined||this.common[k]==="1")?"1":"0";
       if(mask[k]==="1"){const a=this.byRole[k]??(this.byRole[k]=[]);a[wi]=(a[wi]??0)|bit;}}
     this.common=shared;}
   this.groups[i].push(value);
 }
 *candidates(facet:Record<string,unknown>,metrics:SupportIndexWork):IterableIterator<T>{
   const right=maskOf(this.keys,facet);if(!right||!this.common)return;
   let cache=this.accepted.get(right);if(!cache)this.accepted.set(right,cache={through:0,words:[]});
   const list=cache.words,first=cache.through;
   if(first<this.groups.length){metrics.supportSetComparisons++;
     if(compatible(this.common,right)){const active:number[][]=[];
       for(let k=0;k<right.length;k++)if(right[k]==="1"&&this.byRole[k])active.push(this.byRole[k]!);
       for(let w=first>>>5;w*32<this.groups.length;w++){const rest=this.groups.length-w*32;let keep=rest>=32?-1:(1<<rest)-1;
         if(w===(first>>>5))keep&=-1<<(first&31);
         for(const block of active){metrics.supportIndexWordReads++;keep&=~(block[w]??0);if(!keep)break;}
         if(keep){if(list.length&&list[list.length-2]===w)list[list.length-1]|=keep;else list.push(w,keep);}}}
     cache.through=this.groups.length;}
   for(let i=0;i<list.length;i+=2){let keep=list[i+1];while(keep){const bit=keep&-keep,position=(list[i]<<5)+(31-Math.clz32(bit));
      yield* this.groups[position];keep^=bit;}}
 }
}
