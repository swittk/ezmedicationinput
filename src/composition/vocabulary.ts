/** Finite lexical table and actual original matches. The bound follows from
 * the installed token sequences, not a caller's numerical assertion. The key
 * is fixed at installation and read once per original token identity/vector. */
export interface Vocabulary {
 readonly maxWidth:number|null;readonly perStart:number|null;readonly perEnd:number|null;
}
export interface VocabularyMatch<T,R> {readonly row:R;readonly start:number;readonly end:number;readonly first:T;readonly last:T}
type Entry<R>={readonly row:R;readonly serial:number};
type Node<R>={children:Map<string,Node<R>>;leaves:Entry<R>[]};
export interface SourceWork {readonly basis:"immutable-trie"|"token-record"|"indexed-original-endpoints"|"indexed-token-run"|"original-partition"|"uncovered-original-words";readonly perOrdinaryPostingReads?:number;readonly setupUnitReads:number;readonly maxPointReads:number;readonly maxValidationReads:number}
const work=new WeakMap<object,SourceWork>();export function sourceWork(v:object){return work.get(v);}
// Static codomain queries use this same immutable set of registered rows.
const finiteCatalogs=new WeakMap<object,Node<unknown>>();
function* installedRows(root:Node<unknown>){const pending=[root];while(pending.length){const n=pending.pop()!;
 for(const entry of n.leaves)yield entry.row;for(const child of n.children.values())pending.push(child);}}
export function finiteCatalog(v:Vocabulary){const root=finiteCatalogs.get(v);return root&&installedRows(root);}
const tables=new WeakSet<object>(), evidence=new WeakMap<object,{table:Vocabulary;input:readonly unknown[];start:number;end:number;context?:object;valid?:()=>boolean}>();
/** Choose existing lexical-token fields, never a callback over the utterance.
 * No projection means the input tokens themselves are strings. */
export function tokenText<T extends object>(...fields:(keyof T & string)[]){return Object.freeze(fields.slice());}
function readKey(t:unknown,fields?:readonly string[]){
 if(!fields){if(typeof t!=="string")throw TypeError("String source token required");return t;}
 if(!t||typeof t!=="object")throw TypeError("Original lexical token required");
 for(const f of fields){const d=Object.getOwnPropertyDescriptor(t,f);if(!d)continue;if(!("value" in d))throw TypeError("Original token text must be a stored field");
   if(typeof d.value==="string")return d.value;}
 throw TypeError("Missing original token text");
}
const node=<R>():Node<R>=>({children:new Map(),leaves:[]});
export function lexicalVocabulary<R,T=string>(rows:readonly R[],sequence:(r:R)=>readonly string[],tokenFields?:readonly (keyof T & string)[]){
 if(tokenFields!==undefined&&!Array.isArray(tokenFields))throw TypeError("Original token field sequence required");const fields=tokenFields&&Object.freeze(tokenFields.slice());
 const root=node<R>(),reverse=node<R>();let maxWidth=0;
 function add(n:Node<R>,words:readonly string[],e:Entry<R>){for(const w of words){let c=n.children.get(w);if(!c)n.children.set(w,c=node());n=c;}n.leaves.push(e);}
 for(let i=0;i<rows.length;i++){const row=rows[i],words=Array.from(sequence(row));if(words.length===0||words.some(w=>typeof w!=="string"||w.length===0))throw TypeError("Vocabulary rule requires nonempty original token sequence");
   maxWidth=Math.max(maxWidth,words.length);const e={row,serial:i};add(root,words,e);add(reverse,words.reverse(),e);}
 function fanout(r:Node<R>){const stack=[{r,count:0}];let m=0;while(stack.length){const a=stack.pop()!,count=a.count+a.r.leaves.length;if(count>m)m=count;for(const c of a.r.children.values())stack.push({r:c,count});}return m;}
 const perStart=fanout(root),perEnd=fanout(reverse);
 type Cache={keys:Map<number,{ref:T;text:string}>;matches:Map<number,readonly VocabularyMatch<T,R>[]>};
 const cache=new WeakMap<readonly T[],Cache>();
 const table=Object.freeze({maxWidth,perStart,perEnd,at(input:readonly T[],start:number):readonly VocabularyMatch<T,R>[]{
   if(!Number.isInteger(start)||start<0||start>input.length)throw RangeError("Invalid lexical start");
   let state=cache.get(input);if(!state)cache.set(input,state={keys:new Map(),matches:new Map()});
   const seen=state.matches.get(start);if(seen)return seen;
   const out:VocabularyMatch<T,R>[]=[];let p=root;
   for(let i=start;i<input.length&&p.children.size;i++){let k=state.keys.get(i);if(k===undefined){k={ref:input[i],text:readKey(input[i],fields)};state.keys.set(i,k);}
    const c=p.children.get(k.text);if(!c)break;p=c;for(const e of p.leaves){const match=Object.freeze({row:e.row,first:input[start],last:input[i],start,end:i+1});
      const end=i+1,cache=state;
      evidence.set(match,{table,input,start,end,valid:()=>{for(let j=start;j<end;j++){const stored=cache.keys.get(j)!;if(input[j]!==stored.ref||readKey(input[j],fields)!==stored.text)return false;}return true;}});out.push(match);}}
   state.matches.set(start,Object.freeze(out));return out;
 }});
 finiteCatalogs.set(table,root);tables.add(table);work.set(table,Object.freeze({basis:"immutable-trie",setupUnitReads:0,maxPointReads:maxWidth*(1+(fields?.length??0))+1,maxValidationReads:maxWidth*(1+(fields?.length??0))}));return table;
}
export function isVocabulary(x:unknown):x is Vocabulary{return !!x&&typeof x==="object"&&tables.has(x);}
export function verifyVocabulary(v:Vocabulary,match:object,input:readonly unknown[]|undefined,start:number,end:number,context?:object){
 const e=evidence.get(match);if(!e||e.table!==v||e.context!==undefined&&e.context!==context||e.input!==input||e.start!==start||e.end!==end||e.valid&&!e.valid())throw TypeError("Unlicensed vocabulary occurrence, token vector or extent");
}

/** Preserve the original position recognizer's true cardinality. A functional
 * source is not an arbitrary callback emitting a list: one cached result per
 * input/start is addressable and issued. No width, per-end, or recognition
 * time bound is inferred. In particular, the result's extent is not clipped.
 * Context (including immutable options) is closed over by this per-run source.
 * Input is supplied by the actual registered scanner, not by source metadata. */
function sourceFromEndpoint<T,R,C extends object|undefined>(startOrEnd:"start"|"end"|"token",recognize:(input:readonly T[],point:number,context:C)=>{readonly other?:number;readonly row:R}|undefined){
 const cache=new WeakMap<object,WeakMap<readonly T[],Map<number,VocabularyMatch<T,R>|null>>>();
 const table=Object.freeze({maxWidth:startOrEnd==="token"?1:null,perStart:startOrEnd==="end"?null:1,perEnd:startOrEnd==="start"?null:1,at(input:readonly T[],point:number,...contextArg:C extends undefined?[]:[C]):VocabularyMatch<T,R>|undefined{
   if(!Number.isInteger(point)||point<0||point>input.length||startOrEnd!=="end"&&point===input.length||startOrEnd==="end"&&point===0)throw RangeError("Invalid original functional source endpoint");
   const context=contextArg[0] as C;let runs=cache.get(context??input);if(!runs)cache.set(context??input,runs=new WeakMap());
   let c=runs.get(input);if(!c)runs.set(input,c=new Map());if(c.has(point))return c.get(point)??undefined;
   const x=recognize(input,point,context);if(x===undefined){c.set(point,null);return;}
   const start=startOrEnd==="end"?x.other!:point,end=startOrEnd==="token"?point+1:startOrEnd==="end"?point:x.other!;
   if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start||end>input.length)throw RangeError("Invalid original functional source extent");
   const first=input[start],last=input[end-1],match=Object.freeze({row:x.row,start,end,first,last});
   evidence.set(match,{table,input,context,start,end,valid:()=>input[start]===first&&input[end-1]===last});c.set(point,match);return match;
 }});tables.add(table);return table;
}

export function functionalSource<T,R,C extends object|undefined=undefined>(recognize:(input:readonly T[],start:number,context:C)=>{readonly end:number;readonly row:R}|undefined){
 return sourceFromEndpoint<T,R,C>("start",(input,point,context)=>{const v=recognize(input,point,context);return v&&{other:v.end,row:v.row};});
}
export function endingSource<T,R,C extends object|undefined=undefined>(recognize:(input:readonly T[],end:number,context:C)=>{readonly start:number;readonly row:R}|undefined){
 return sourceFromEndpoint<T,R,C>("end",(input,point,context)=>{const v=recognize(input,point,context);return v&&{other:v.start,row:v.row};});
}

/** A token annotation has no user-supplied endpoint. The registered reader
 * can supply at most one lexical meaning; both edges and its density follow
 * from the actual coordinate, never an asserted bound or a row property. */
export function functionalTokenSource<T,R,C extends object|undefined=undefined>(read:(token:T,index:number,context:C)=>R|undefined){
 return sourceFromEndpoint<T,R,C>("token",(input,index,ctx)=>{
   const row=read(input[index],index,ctx);return row===undefined?undefined:{row};
 });
}

/** Original stored data paths, not a reader callback. This is a bounded
 * source primitive; a user function that happens to return one is not. */
export function ownData(record:unknown,path:readonly string[]):unknown{
 let x=record;for(const k of path){if(x===null||typeof x!=="object")return;
   const d=Object.getOwnPropertyDescriptor(x,k);if(!d)return;if(!("value" in d))throw TypeError("Lexical path traverses computed property "+k);x=d.value;}return x;
}
export function storedToken<T,R>(...path:string[]){
 const keys=Object.freeze(path.slice());
 const t=sourceFromEndpoint<T,R,undefined>("token",(input,i)=>{const v=ownData(input[i],keys);return v===undefined||v===null?undefined:{row:v as R};});
 work.set(t,Object.freeze({basis:"token-record",setupUnitReads:0,maxPointReads:1+keys.length,maxValidationReads:2}));return t;
}
/** Read one immutable lexical record on a complete fixed tuple of original
 * tokens. No recognizer can return a different extent or additional rows.
 * All tuple identities are rechecked against the issuing vector. */
export function originalTokenTuple<T,R>(slots:readonly string[],...rowPath:string[]){
 const width=slots.length,keys=Object.freeze(rowPath.slice());
 if(!width)throw TypeError("Empty original token tuple");
 const cache=new WeakMap<readonly T[],Map<number,VocabularyMatch<T,R>|null>>();
 const table=Object.freeze({maxWidth:width,perStart:1,perEnd:1,at(input:readonly T[],start:number){
  if(!Number.isInteger(start)||start<0||start>=input.length)throw RangeError("Invalid original tuple start");
  if(start+width>input.length)return;
  let c=cache.get(input);if(!c)cache.set(input,c=new Map());
  if(c.has(start))return c.get(start)??undefined;
  const row=ownData(input[start],keys) as R|undefined;
  if(row===undefined||row===null){c.set(start,null);return;}
  const end=start+width,original=input.slice(start,end),first=original[0],last=original[width-1];
  const m=Object.freeze({start,end,row,first,last});c.set(start,m);
  evidence.set(m,{table,input,start,end,valid:()=>ownData(input[start],keys)===row&&original.every((x,i)=>x===input[start+i])});return m;
 }});tables.add(table);work.set(table,Object.freeze({basis:"token-record",setupUnitReads:0,maxPointReads:width+keys.length+2,maxValidationReads:width+keys.length+1}));return table;
}
type Coordinates={readonly first:string;readonly last:string};
const originalCoordinates=new WeakMap<readonly unknown[],Map<string,{starts:Map<number,number>;ends:Map<number,number>}>>();
function coordinateIndex(tokens:readonly unknown[],p:Coordinates){
 const id=JSON.stringify([p.first,p.last]);let maps=originalCoordinates.get(tokens);if(!maps)originalCoordinates.set(tokens,maps=new Map());const seen=maps.get(id);if(seen)return seen;
 const starts=new Map<number,number>(),ends=new Map<number,number>();
 for(let i=0;i<tokens.length;i++){const a=ownData(tokens[i],[p.first]),b=ownData(tokens[i],[p.last]);
   if(typeof a!=="number"||typeof b!=="number"||!Number.isSafeInteger(a)||!Number.isSafeInteger(b))throw TypeError("Missing original physical coordinates");
   // Same first matching coordinate as the original tokenizer's boundary lookup.
   if(!starts.has(a))starts.set(a,i);if(!ends.has(b))ends.set(b,i+1);}
 const index={starts,ends};maps.set(id,index);return index;
}
/** An actual source token stores the original first/last physical offsets.
 * Index every physical token once; subsequent readings follow the stored
 * endpoints. No inferred extent, suffix walk, free scanner or clipping. */
export function locatedTokenRecord<T,R>(orientation:"start"|"end",tokenPath:readonly string[],rowStart:readonly string[],rowEnd:readonly string[],physical:Coordinates){
 const path=Object.freeze([...tokenPath]),a=Object.freeze([...rowStart]),b=Object.freeze([...rowEnd]),coords=Object.freeze({...physical});
 const table=sourceFromEndpoint<T,R,undefined>(orientation,(tokens,i)=>{
   const row=ownData(tokens[orientation==="start"?i:i-1],path);if(row===undefined||row===null)return;
   const start=ownData(row,a),end=ownData(row,b);if(typeof start!=="number"||typeof end!=="number")return;
   // Coextensive expanded original tokens are still distinct receipts.
   // The token nominating this record fixes its own endpoint; at the far
   // side the original tokenizer chooses the first matching physical extent.
   const index=coordinateIndex(tokens,coords),firstEnd=index.ends.get(end);
   const l=orientation==="start"?i:index.starts.get(start);
   const r=orientation==="end"?i:firstEnd===undefined?undefined:Math.max(i+1,firstEnd);
   if(l===undefined||r===undefined||r<=l)return;
   if(ownData(tokens[l],[coords.first])!==start||ownData(tokens[r-1],[coords.last])!==end)return;
   return {row:row as R,other:orientation==="start"?r:l};
 });
 work.set(table,Object.freeze({basis:"indexed-original-endpoints",setupUnitReads:2,maxPointReads:7+path.length+a.length+b.length,maxValidationReads:2}));return table;
}

/** A physical pair describes the extent BETWEEN original delimiters. Neither
 * endpoint claims that every lexical word enclosed there was recognized.
 * An ordinary located-token record (e.g. a registered dose unit) still does. */
const geometrySources=new WeakSet<object>();
export const enclosureGeometrySource=(v:Vocabulary)=>geometrySources.has(v);
export function locatedEnclosurePair<T,R>(opening:readonly string[],closing:readonly string[],a:readonly string[],b:readonly string[],physical:Coordinates){
 const start=locatedTokenRecord<T,R>("start",opening,a,b,physical),end=locatedTokenRecord<T,R>("end",closing,a,b,physical);
 geometrySources.add(start);geometrySources.add(end);return {start,end};
}

/** Every suffix of a genuine contiguous stored-token run, including interior
 * starts required by alternative licensed daughters. One reverse successor
 * index per original immutable token vector; no longest-width limit and no
 * false per-end claim. The row is a marker, not an invented quantity. */
export function tokenRunSuffix<T>(accepted:ReadonlySet<string>|readonly string[],tokenPath:readonly string[]){
 const words=new Set(accepted),path=Object.freeze(tokenPath.slice()),cache=new WeakMap<readonly T[],Uint32Array>();
 const table=sourceFromEndpoint<T,true,undefined>("start",(input,i)=>{
   let ends=cache.get(input);if(!ends){ends=new Uint32Array(input.length+1);ends[input.length]=input.length;
    for(let j=input.length-1;j>=0;j--){const key=ownData(input[j],path);
     ends[j]=typeof key==="string"&&words.has(key)?ends[j+1]:j;}
    cache.set(input,ends);}
   return ends[i]!==i?{other:ends[i],row:true}:undefined;
 });
 work.set(table,Object.freeze({basis:"indexed-token-run",setupUnitReads:3+path.length,maxPointReads:1,maxValidationReads:2}));return table;
}


// A partition's opaque postings may be ranked below source-backed readings.
// Only this engine-owned primitive can mark a match as unanalysed coverage.
const unanalysed=new WeakSet<object>(),localResiduals=new WeakSet<object>();
export function independentOpaqueSource(v:unknown):boolean{return opaqueCoverageSource(v)&&!localResiduals.has(v as object);}
export function opaqueCoverageSource(v:unknown):boolean{return !!v&&typeof v==="object"&&unanalysed.has(v);}
/** Offer complete nonempty independent intervals, never their substrings.
 * Source lexical nominators are original finite tries, not caller callbacks.
 * Enclosure offsets exclude boundaries internal to real original grouping. */
export function originalSegments<T extends object>(cuts:ReturnType<typeof lexicalVocabulary<string,T>>,cutReadings:readonly string[],continuations:ReturnType<typeof lexicalVocabulary<any,T>>,span:{start:keyof T & string;end:keyof T & string; enclosure:keyof T & string; enclosureEnd:string;cutEvidence:keyof T & string;raw:keyof T & string;labelEndings:readonly string[]},localAfter?:ReturnType<typeof lexicalVocabulary<string,T>>){
 const a=sourceWork(cuts),b=sourceWork(continuations),c=localAfter&&sourceWork(localAfter),usable=new Set(cutReadings),labelEnds=new Set(span.labelEndings);
 if(localAfter&&(c?.basis!=="immutable-trie"||localAfter.maxWidth!==1))throw TypeError("Local partition delimiter must be an original one-token trie");
 if(a?.basis!=="immutable-trie"||b?.basis!=="immutable-trie"||cuts.maxWidth!==1)throw TypeError("Partitions require a one-token original delimiter table and a finite original continuation table");
 const cache=new WeakMap<readonly T[],Map<number,number>>(),issued=new WeakMap<readonly T[],Map<number,VocabularyMatch<T,true>>>();
 const table=Object.freeze({maxWidth:null,perStart:1,perEnd:1,at(input:readonly T[],start:number){
   if(!Number.isInteger(start)||start<0||start>=input.length)throw RangeError("Invalid original partition start");
   let spans=cache.get(input);
   if(!spans){spans=new Map();const next=new Uint8Array(input.length+1),prev=new Uint8Array(input.length+1);
    for(let i=0;i<input.length;i++)for(const m of continuations.at(input,i)){next[i]=1;prev[m.end]=1;}
    let s=0,enclosedUntil=-1,openLabel=false,regions=0,localStart=-1;
    for(let i=0;i<input.length;i++){
      const t=input[i],raw=ownData(t,[span.raw]);if(typeof raw==="string"&&labelEnds.has(raw.charAt(raw.length-1)))openLabel=true;
      const root=ownData(t,[span.enclosure,span.enclosureEnd]);if(typeof root==="number")enclosedUntil=Math.max(enclosedUntil,root);
      const offset=ownData(t,[span.start]);
      if(localAfter&&localStart<0&&typeof offset==="number"&&offset>=enclosedUntil&&localAfter.at(input,i).length)localStart=i+1;
      if(typeof offset!=="number"||offset<enclosedUntil||ownData(t,[span.cutEvidence])!==true||next[i+1]||prev[i]||!cuts.at(input,i).some(m=>usable.has(m.row)))continue;
      if(i>s){regions++;const near=localAfter?localStart:s;if(!openLabel&&near>=0&&near<i)spans.set(near,i);} s=i+1;openLabel=false;localStart=-1;
    }
    if(s<input.length){regions++;const near=localAfter?localStart:s;if(!openLabel&&near>=0&&near<input.length)spans.set(near,input.length);}
    // A lone opaque sentence is already the existing editable input. Don't
    // nominate fragments within it or manufacture coverage from punctuation.
    if(!localAfter&&regions<2)spans.clear();cache.set(input,spans);
   }
   const end=spans.get(start);if(end===undefined)return;
   let matches=issued.get(input);if(!matches)issued.set(input,matches=new Map());const previous=matches.get(start);if(previous)return previous;
   const first=input[start],last=input[end-1],match=Object.freeze({start,end,first,last,row:true as const});matches.set(start,match);
   evidence.set(match,{table,input,start,end,valid:()=>input[start]===first&&input[end-1]===last});return match;
 }});
 tables.add(table);unanalysed.add(table);if(localAfter)localResiduals.add(table);work.set(table,Object.freeze({basis:"original-partition",setupUnitReads:10+(c?.maxPointReads??0)+(localAfter?.perStart??0)+a.maxPointReads+cuts.perStart+b.maxPointReads+2*continuations.perStart,maxPointReads:1,maxValidationReads:2}));return table;
}

type GapIndex={input:readonly unknown[];matches:Map<number,VocabularyMatch<any,true>>};
type GapPlan={path:readonly string[];word:string;runs:WeakMap<object,GapIndex>};
const gaps=new WeakMap<object,GapPlan>();
const gapSchemas=new WeakMap<object,readonly object[]>(),verifiedSchemas=new WeakMap<object,WeakSet<object>>();
/** Maximal runs of actual words still uncovered by any installed ordinary
 * lexical meaning. A run has at most one beginning and one end; there are
 * no prefix/suffix guesses. No noun, drug, clock or role is inferred here. */
export function uncoveredOriginalWords<T>(path:readonly (keyof T&string)[],word:string){
 const runs=new WeakMap<object,GapIndex>();
 const table=Object.freeze({maxWidth:null,perStart:1,perEnd:1,at(input:readonly T[],start:number,ctx:object):VocabularyMatch<T,true>|undefined{
   const run=runs.get(ctx);return run?.input===input?run.matches.get(start):undefined;
 }});
 gaps.set(table,{path:Object.freeze(path.slice()),word,runs});tables.add(table);
 work.set(table,Object.freeze({basis:"uncovered-original-words",setupUnitReads:6+path.length,perOrdinaryPostingReads:2,maxPointReads:1,maxValidationReads:2}));return table;
}
export const uncoveredWordSource=(v:Vocabulary)=>gaps.has(v);
/** Internal scanner pass. All ordinary facts were already emitted by their
 * respective original issuers (not program-level opaque partitions). Two
 * boundary increments per ordinary posting, then one token-class walk. */
export function indexUncoveredWords<T>(table:Vocabulary,input:readonly T[],limit:number,ctx:object,ports:readonly object[],covered:Int32Array){
 const plan=gaps.get(table)!;const matches=new Map<number,VocabularyMatch<T,true>>();let start=-1,active=0;
 for(let i=0;i<=limit;i++){active+=covered[i];const uncovered=i<limit&&!active&&ownData(input[i],plan.path)===plan.word;
  if(uncovered){if(start<0)start=i;continue;}if(start<0)continue;
  const end=i,l=start,first=input[l],last=input[i-1],m=Object.freeze({row:true as const,start:l,end:i,first,last});
  matches.set(l,m);evidence.set(m,{table,input,context:ctx,start:l,end,valid:()=>input[l]===first&&input[end-1]===last});gapSchemas.set(m,ports);start=-1;}
 plan.runs.set(ctx,{input,matches});
}
/** Lexical absence is relative to an actual installed schema. A narrower
 * grammar's uncovered evidence cannot be reused after restoring any issuer. */
export function checkUncoveredSchema(match:object,lexical:ReadonlySet<object>){
 const src=gapSchemas.get(match);if(!src)return;
 let known=verifiedSchemas.get(lexical);if(!known)verifiedSchemas.set(lexical,known=new WeakSet());
 if(known.has(src))return;
 if(src.length!==lexical.size||src.some(p=>!lexical.has(p)))throw TypeError("Uncovered word occurrence derives from a different registered vocabulary");
 known.add(src);
}
