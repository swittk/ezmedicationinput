/** Finite lexical table and actual original matches. The bound follows from
 * the installed token sequences, not a caller's numerical assertion. The key
 * is fixed at installation and read once per original token identity/vector. */
export interface Vocabulary {
 readonly maxWidth:number;readonly perStart:number;readonly perEnd:number;
}
export interface VocabularyMatch<T,R> {readonly row:R;readonly start:number;readonly end:number;readonly first:T;readonly last:T}
type Entry<R>={readonly row:R;readonly serial:number};
type Node<R>={children:Map<string,Node<R>>;leaves:Entry<R>[]};
const tables=new WeakSet<object>(), evidence=new WeakMap<object,{table:Vocabulary;input:readonly unknown[];start:number;end:number}>();
const node=<R>():Node<R>=>({children:new Map(),leaves:[]});
export function lexicalVocabulary<T,R>(rows:readonly R[],sequence:(r:R)=>readonly string[],key:(token:T)=>string){
 const root=node<R>(),reverse=node<R>();let maxWidth=0;
 function add(n:Node<R>,words:readonly string[],e:Entry<R>){for(const w of words){let c=n.children.get(w);if(!c)n.children.set(w,c=node());n=c;}n.leaves.push(e);}
 for(let i=0;i<rows.length;i++){const row=rows[i],words=Array.from(sequence(row));if(words.length===0||words.some(w=>typeof w!=="string"||w.length===0))throw TypeError("Vocabulary rule requires nonempty original token sequence");
   maxWidth=Math.max(maxWidth,words.length);const e={row,serial:i};add(root,words,e);add(reverse,words.reverse(),e);}
 function fanout(r:Node<R>){const stack=[{r,count:0}];let m=0;while(stack.length){const a=stack.pop()!,count=a.count+a.r.leaves.length;if(count>m)m=count;for(const c of a.r.children.values())stack.push({r:c,count});}return m;}
 const perStart=fanout(root),perEnd=fanout(reverse);
 type Cache={keys:Map<number,string>;matches:Map<number,readonly VocabularyMatch<T,R>[]>};
 const cache=new WeakMap<readonly T[],Cache>();
 const table=Object.freeze({maxWidth,perStart,perEnd,at(input:readonly T[],start:number):readonly VocabularyMatch<T,R>[]{
   if(!Number.isInteger(start)||start<0||start>input.length)throw RangeError("Invalid lexical start");
   let state=cache.get(input);if(!state)cache.set(input,state={keys:new Map(),matches:new Map()});
   const seen=state.matches.get(start);if(seen)return seen;
   const out:VocabularyMatch<T,R>[]=[];let p=root;
   for(let i=start;i<input.length&&p.children.size;i++){let k=state.keys.get(i);if(k===undefined){k=key(input[i]);if(typeof k!=="string")throw TypeError("Invalid vocabulary token key");state.keys.set(i,k);}
    const c=p.children.get(k);if(!c)break;p=c;for(const e of p.leaves){const match=Object.freeze({row:e.row,first:input[start],last:input[i],start,end:i+1});
      evidence.set(match,{table,input,start,end:i+1});out.push(match);}}
   state.matches.set(start,Object.freeze(out));return out;
 }});
 tables.add(table);return table;
}
export function isVocabulary(x:unknown):x is Vocabulary{return !!x&&typeof x==="object"&&tables.has(x);}
export function verifyVocabulary(v:Vocabulary,match:object,input:readonly unknown[]|undefined,start:number,end:number){
 const e=evidence.get(match);if(!e||e.table!==v||e.input!==input||e.start!==start||e.end!==end)throw TypeError("Unlicensed vocabulary occurrence, token vector or extent");
}
