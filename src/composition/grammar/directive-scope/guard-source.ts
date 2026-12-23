import {finiteConditionGuardSurfaces} from "../../../advice-locale-adapter";
import type {ConditionMarkerSurface} from "../../../condition-guard-vocabulary";
import {getInstructionActionLocaleAdapter} from "../../../instruction-locale-providers";
import {medicationConditionLexicalFeatures} from "../../../medication-condition";
import {lexInput} from "../../../lexer/lex";
import type {LexToken} from "../../../lexer/token-types";
import {AdviceRelation} from "../../../types";
import {boundedPort,mappedLexical,oneOf,lexicalVocabulary,tokenText} from "../../bounded";
import type {CompositionSourceContext as Context} from "../../source-context";
import type {Lead,LeadFacet} from "./condition";
import type {sourceOccurrence} from "../../original-source";

interface Entry<T>{readonly row:T;readonly words:readonly string[]}
function vocabulary<T>(rows:readonly T[],surfaces:(r:T)=>readonly string[],locale:string){
 const entries:Entry<T>[]=[];
 for(const row of rows){
   const keys=new Set<string>();
   for(const text of surfaces(row)){
     const words=lexInput(text,{locale}).map(t=>t.lower),key=JSON.stringify(words);
     if(!words.length||keys.has(key))continue;
     keys.add(key);entries.push({row,words});
   }
 }
 return lexicalVocabulary<Entry<T>,LexToken>(entries,r=>r.words,tokenText<LexToken>("lower"));
}
export function registeredGuardHeads(locale:string){
 const language=medicationConditionLexicalFeatures(locale),rows=finiteConditionGuardSurfaces(language);
 const prefix=getInstructionActionLocaleAdapter(locale)?.affirmativeAlternativePrefix?.trim();
 const heads=vocabulary(rows??[],r=>r.optionalSpaces?[r.text,r.text.replace(/ /g,"")]:[r.text],locale);
 const consequent=vocabulary(prefix?[prefix]:[],text=>[text],locale);
 type Physical=ReturnType<typeof sourceOccurrence>;
 const conditionLeadPort=boundedPort<LeadFacet,Lead>("directive-scope.condition-lead",{
   relation:oneOf(AdviceRelation.If,AdviceRelation.Unless)
 },mappedLexical(heads,(m,_c:Context,e:Physical)=>{
   const marker=m.row.row.marker,relation=marker==="unless"?AdviceRelation.Unless:AdviceRelation.If;
   return {facet:{relation},value:{relation,range:e.range,...(marker==="only-if"?{restrictive:true as const}:{})}};
 },{endOffsets:[0],accept:(m,local)=>
   originalSurface(local.text,m.last.sourceEnd,local.following[0],m.row.row)}));
 const consequentPort=boundedPort<{},object>("directive-scope.consequent-operator",{},mappedLexical(consequent,
   (m,_c:Context)=>({facet:{},value:m}),{accept:(m,local)=>
     local.text.toLowerCase().replace(/\s+/gu," ")===m.row.row.toLowerCase().replace(/\s+/gu," ")}));
 return {language,conditionLeadPort,consequentPort};
}
/** Compare the actual nominated finite words, not the suffix. Whitespace
 * between them belongs to this same occurrence. No search or regex over
 * the remainder at every token; only a declared literal may look ahead. */
function originalSurface(input:string,sourceEnd:number,next:LexToken|undefined,row:ConditionMarkerSurface):boolean{
 let at=0;const end=input.length;
 for(const [index,word] of row.text.toLowerCase().split(" ").entries()){
   if(index){
     const prior=at;while(at<end && /\s/u.test(input[at]))at++;
     if(prior===at&&!row.optionalSpaces)return false;
   }
   if(at+word.length>end||input.slice(at,at+word.length).toLowerCase()!==word)return false;
   at+=word.length;
 }
 if(at!==end)return false;
 if(row.english&&row.marker==="if" && (!next||next.sourceStart===sourceEnd))return false;
 if(row.following && !next?.original.startsWith(row.following))return false;
 return true;
}
