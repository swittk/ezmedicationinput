import type {Vocabulary,VocabularyMatch} from "./vocabulary";
import {verifyVocabulary,ownData} from "./vocabulary";
import {checkSpelling,spellingWork,type LiteralSpelling} from "./lexical-spelling";
import type {Lexeme,Port} from "./kernel";
type Any=any;
type View<I,R>={readonly facet:I;readonly value:R;readonly score?:number;readonly preference?:string};
type MatchOf<V>=V extends {at(...a:any[]):infer M}?NonNullable<M> extends readonly (infer E)[]?E:NonNullable<M>:never;
type Scope={readonly tokens:readonly unknown[]};
type Local<C extends Scope>={readonly text:string;readonly options:C extends {options?:infer O}?O|undefined:undefined;readonly nearby:readonly (C["tokens"][number]|undefined)[];readonly following:readonly (C["tokens"][number]|undefined)[]};
type Physical<M,C extends Scope>={readonly source?:"match"|"first"|"row.source"|"occurrence";readonly spelling?:LiteralSpelling;readonly offsets?:readonly number[];readonly endOffsets?:readonly number[];readonly accept?:(m:M,local:Local<C>)=>boolean};
const mappings=new WeakMap<object,{v:Vocabulary;read:(m:any,c:any,s:any)=>View<any,any>|undefined;physical:Physical<any,any>}>(), portMappings=new WeakMap<object,object>();
const stamps=new WeakMap<object,{fact:Lexeme<any>;scope:Scope}>();
/** The table chooses the exact original row; its installed mapping is the
 * only function allowed to construct that row's source facet and result.
 * Fact builders do not accept a second, potentially substituted payload. */
export function mappedLexical<V extends Vocabulary,I,R,C extends Scope,S extends object>(v:V,read:(match:MatchOf<V>,context:C,original:S)=>View<I,R>|undefined,physical:Physical<MatchOf<V>,C>={}){
 if(physical.spelling){spellingWork(physical.spelling);if(v.perStart===null||v.perEnd===null)throw TypeError("Spelling requires bounded original readings at both endpoints");}
 if((physical.accept||physical.spelling)&&v.maxWidth===null)throw TypeError("A physical spelling restriction requires a finite lexical span");
 const offsets=Object.freeze((physical.offsets??[]).slice()),endOffsets=Object.freeze((physical.endOffsets??[]).slice());
 if(offsets.some(n=>!Number.isSafeInteger(n))||endOffsets.some(n=>!Number.isSafeInteger(n)))throw TypeError("Invalid original lexical incidence");
 const options=Object.freeze({lexical:v});mappings.set(options,{v,read,physical:Object.freeze({...physical,offsets,endOffsets})});return options;
}
export function bindLexicalMapping(p:object,options?:object){if(options&&mappings.has(options))portMappings.set(p,options);}
/** The exact vocabulary and row mapper installed on this port. No family
 * input enumerator can suppress a rival reading or widen its endpoint. */
export function lexicalDeclaration(port:object){
 const key=portMappings.get(port);return key?mappings.get(key):undefined;
}
export function hasLexicalMapping(p:object){return portMappings.has(p);}
export function storedOriginal(row:unknown):object{
 const d=row&&typeof row==="object"?Object.getOwnPropertyDescriptor(row,"source"):undefined;
 if(!d||!("value" in d)||!d.value||typeof d.value!=="object")throw TypeError("Expected original source on the registered row");
 return d.value;
}
export function readAdmittedMatch<I,R>(port:Port<I,R>,match:object,context:Scope,source:object):Lexeme<I>|undefined{
 const opt=portMappings.get(port),mapping=opt&&mappings.get(opt);if(!mapping)throw TypeError("No installed lexical row mapping at "+port.id);
 const m=match as VocabularyMatch<unknown,unknown>,{start,end}=m;
 verifyVocabulary(mapping.v,match,context.tokens,start,end,context);
 const rule=mapping.physical;
 if(rule.source==="first"&&source!==m.first || rule.source==="match"&&source!==m ||
    rule.source==="row.source"&&source!==storedOriginal(m.row))throw TypeError("Wrong original row source: "+port.id);
 if(rule.spelling){
   const input=ownData(context,["state","input"]),a=ownData(m.first,["sourceStart"]),b=ownData(m.last,["sourceEnd"]);
   if(typeof input!=="string"||typeof a!=="number"||typeof b!=="number")throw TypeError("Spelling requires original physical input");
   let following:{gap:string;token?:object}|undefined;
   if(spellingWork(rule.spelling).needsFollowing){
    const token=context.tokens[end] as object|undefined,after=token?ownData(token,["sourceStart"]):input.length;
    if(typeof after!=="number")throw TypeError("Original following source offset is required");
    following={gap:input.slice(b,after),token};
   }
   const preceding=spellingWork(rule.spelling).needsPreceding&&a>0?input[a-1]:undefined;
   if(!checkSpelling(rule.spelling,m.row,input.slice(a,b),following,preceding))return;
 }
 if(rule.accept){
   const local={text:(source as {text?:string}).text??"",options:(context as {options?:any}).options,nearby:(rule.offsets??[]).map(n=>context.tokens[start+n]),following:(rule.endOffsets??[]).map(n=>context.tokens[end+n])};
   if(!rule.accept(m,local))return;
 }
 const view=mapping.read(match,context,source);if(!view)return;const {facet,score=0,preference}=view;
 const reading=Object.freeze(Object.create(null)) as object;
 const fact=Object.freeze({port,start,end,value:Object.freeze(facet),source,score,preference,vocabularyMatch:match,mappedReading:reading,selectedResult:Object.freeze({get value(){return view.value;}})});
 stamps.set(reading,{fact,scope:context});return fact;
}
export function readMatched<I,R>(port:Port<I,R>,match:object,context:Scope,source:object):Lexeme<I>{
 const f=readAdmittedMatch(port,match,context,source);
 if(!f)throw TypeError("Ineligible original lexical reading: "+port.id);
 return f;
}
export function verifyMappedReading(e:Lexeme<any>,scope:object|undefined){
 if(!hasLexicalMapping(e.port))return;
 const prior=e.mappedReading&&stamps.get(e.mappedReading),f=prior&&prior.fact;
 if(!prior||!f||prior.scope!==scope||e.port!==f.port||e.start!==f.start||e.end!==f.end||e.source!==f.source||e.value!==f.value||
   e.selectedResult!==f.selectedResult||e.score!==f.score||e.preference!==f.preference||e.vocabularyMatch!==f.vocabularyMatch)
   throw TypeError("Substituted registered lexical row, facet, issuer context or selected result: "+e.port.id);
}
