/** A finite original-token neighborhood. Definitions contain data only; no
 * getters, callbacks, suffix searches or clinical phrase receivers. Each test
 * reads one original token at a fixed offset and checks one frozen word set.
 * String comparison/edge normalization is charged by inspected word bytes. */
type Test={offset:number;words:Iterable<string>;not?:true};
export interface WordWindow {readonly steps:number}
type Plan={fields:readonly string[]; trim:Set<string>; arms:readonly (readonly {offset:number;words:Set<string>;not:boolean}[])[]};
const licensed=new WeakMap<WordWindow,Plan>();
export function wordWindow(fields:readonly string[],trimEdges:string,arms:readonly (readonly Test[])[]):WordWindow{
 const slots=Object.freeze(fields.slice());if(!slots.length||slots.some(k=>typeof k!=="string"))throw TypeError("Original token field required");
 const alternatives=arms.map(a=>a.map(t=>{if(!Number.isSafeInteger(t.offset))throw TypeError("Original lexical offset must be fixed");
    const words=new Set(t.words);for(const w of words)if(typeof w!=="string")throw TypeError("Literal lexical alternatives required");
    return {offset:t.offset,words,not:t.not===true};}));
 const result=Object.freeze({steps:1+alternatives.reduce((n,a)=>n+a.length*(slots.length+4),0)});
 licensed.set(result,{fields:slots,trim:new Set(trimEdges),arms:alternatives});return result;
}
export function wordWindowSteps(plan:WordWindow){if(!licensed.has(plan))throw TypeError("Unregistered original lexical window");return plan.steps;}
export function windowMatches(plan:WordWindow,tokens:readonly unknown[],start:number):boolean{
 const spec=licensed.get(plan);if(!spec)throw TypeError("Unregistered original lexical window");
 for(const arm of spec.arms){let pass=true;for(const t of arm){
   const token=tokens[start+t.offset];let surface="";
   if(token&&typeof token==="object")for(const k of spec.fields){const d=Object.getOwnPropertyDescriptor(token,k);
     if(!d)continue;if(!("value" in d))throw TypeError("Original lexical field must be stored");
     if(typeof d.value==="string"){surface=d.value;break;}}
   let l=0,r=surface.length;while(l<r&&spec.trim.has(surface[l]))l++;while(l<r&&spec.trim.has(surface[r-1]))r--;
   if(t.words.has(l===0&&r===surface.length?surface:surface.slice(l,r))===t.not){pass=false;break;}
 }if(pass)return true;}
 return false;
}
