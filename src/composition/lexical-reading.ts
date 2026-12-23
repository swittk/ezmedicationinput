import type {Vocabulary,VocabularyMatch} from "./vocabulary";
import {verifyVocabulary} from "./vocabulary";
import type {Lexeme,Port} from "./kernel";
type Any=any;
type View<I,R>={readonly facet:I;readonly value:R;readonly score?:number;readonly preference?:string};
type MatchOf<V>=V extends {at(...a:any[]):infer M}?NonNullable<M> extends readonly (infer E)[]?E:NonNullable<M>:never;
type Scope={readonly tokens:readonly unknown[]};
type Physical<M,C>={readonly source?:"match"|"first"|((m:M,c:C)=>object);readonly accept?:(m:M,c:C,source:any)=>boolean};
const mappings=new WeakMap<object,{v:Vocabulary;read:(m:any,c:any,s:any)=>View<any,any>;physical:Physical<any,any>}>(), portMappings=new WeakMap<object,object>();
const stamps=new WeakMap<object,{fact:Lexeme<any>;scope:Scope}>();
/** The table chooses the exact original row; its installed mapping is the
 * only function allowed to construct that row's source facet and result.
 * Fact builders do not accept a second, potentially substituted payload. */
export function mappedLexical<V extends Vocabulary,I,R,C extends Scope,S extends object>(v:V,read:(match:MatchOf<V>,context:C,original:S)=>View<I,R>,physical:Physical<MatchOf<V>,C>={}){
 const options=Object.freeze({lexical:v});mappings.set(options,{v,read,physical:Object.freeze({...physical})});return options;
}
export function bindLexicalMapping(p:object,options?:object){if(options&&mappings.has(options))portMappings.set(p,options);}
/** The exact vocabulary and row mapper installed on this port. No family
 * input enumerator can suppress a rival reading or widen its endpoint. */
export function lexicalDeclaration(port:object){
 const key=portMappings.get(port);return key?mappings.get(key):undefined;
}
export function hasLexicalMapping(p:object){return portMappings.has(p);}
export function readAdmittedMatch<I,R>(port:Port<I,R>,match:object,context:Scope,source:object):Lexeme<I>|undefined{
 const opt=portMappings.get(port),mapping=opt&&mappings.get(opt);if(!mapping)throw TypeError("No installed lexical row mapping at "+port.id);
 const m=match as VocabularyMatch<unknown,unknown>,{start,end}=m;
 verifyVocabulary(mapping.v,match,context.tokens,start,end,context);
 const rule=mapping.physical;
 if(rule.source==="first"&&source!==m.first || rule.source==="match"&&source!==m ||
    typeof rule.source==="function"&&source!==rule.source(m,context))throw TypeError("Wrong original row source: "+port.id);
 if(rule.accept&&!rule.accept(m,context,source))return;
 const {facet,value,score=0,preference}=mapping.read(match,context,source);
 const reading=Object.freeze(Object.create(null)) as object;
 const fact=Object.freeze({port,start,end,value:Object.freeze(facet),source,score,preference,vocabularyMatch:match,mappedReading:reading,selectedResult:Object.freeze({value})});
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
