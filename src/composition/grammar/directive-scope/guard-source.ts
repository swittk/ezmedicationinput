import {finiteConditionGuardSurfaces} from "../../../advice-locale-adapter";
import {getInstructionActionLocaleAdapter} from "../../../instruction-locale-providers";
import {medicationConditionLexicalFeatures} from "../../../medication-condition";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {LexToken} from "../../../lexer/token-types";
import {AdviceRelation,type TextRange} from "../../../types";
import {originalSuccessor} from "../program/markers";
import {deriveUnary,slot} from "../../bounded";
import {is} from "../../kernel";
import {boundedPort,declaredLexical,lexRead,oneOf,lexicalVocabulary,tokenText} from "../../bounded";
import {hardDelimiters} from "../program/terminal";
import {literalSpelling} from "../../lexical-spelling";
import type {Lead,LeadFacet} from "./condition";
import type {sourceOccurrence} from "../../original-source";

interface Entry<T>{readonly row:T;readonly words:readonly string[]}
function vocabulary<T>(rows:readonly T[],surfaces:(r:T)=>readonly string[],locale:string){
 const entries:Entry<T>[]=[];
 for(const row of rows){
   const keys=new Set<string>();
   for(const text of surfaces(row)){
     const words=lexVocabulary(text,{locale}).map(t=>t.lower),key=JSON.stringify(words);
     if(!words.length||keys.has(key))continue;
     keys.add(key);entries.push({row,words});
   }
 }
 return lexicalVocabulary<Entry<T>,LexToken>(entries,r=>r.words,tokenText<LexToken>("lower"));
}
/** An overt affirmative marker or the original clause-level Then can open
 * a consequent. A postposed phase adverb or generic temporal succession
 * does not acquire conditional force. */
export const selectedConsequent=boundedPort<{}, {readonly range:TextRange}>("directive-scope.consequent-introducer",{});
export function registeredGuardHeads(locale:string){
 const language=medicationConditionLexicalFeatures(locale),rows=finiteConditionGuardSurfaces(language);
 const prefix=getInstructionActionLocaleAdapter(locale)?.affirmativeAlternativePrefix?.trim();
 const variants=(rows??[]).map(r=>({...r,relation:r.marker==="unless"?AdviceRelation.Unless:AdviceRelation.If,
   restrictive:r.marker==="only-if",spellingMode:r.optionalSpaces?"optional-whitespace" as const:"fold-whitespace" as const,requiredGap:!!r.english&&r.marker==="if"}));
 const heads=vocabulary(variants,r=>r.optionalSpaces?[r.text,r.text.replace(/ /g,"")]:[r.text],locale);
 const consequent=vocabulary(prefix?[prefix]:[],text=>[text],locale);
 type Physical=ReturnType<typeof sourceOccurrence>;
 const conditionLeadPort=boundedPort<LeadFacet,Lead>("directive-scope.condition-lead",{
   relation:oneOf(AdviceRelation.If,AdviceRelation.Unless),restrictive:oneOf(false,true)
 },declaredLexical<typeof heads,LeadFacet,Physical,Lead>(heads,{relation:lexRead("row","row","relation"),restrictive:lexRead("row","row","restrictive")},
   {realize:({match,source})=>({relation:match.row.row.relation,range:source.range,
     ...(match.row.row.marker==="only-if"?{restrictive:true as const}:{})})},
   {source:"occurrence",spelling:literalSpelling({text:["row","text"],mode:{field:["row","spellingMode"]},caseFold:true,
     requireFollowingGap:{field:["row","requiredGap"]},followingStops:hardDelimiters,followingPrefix:{field:["row","following"]}})}));
 const consequentPort=boundedPort<{},Physical>("directive-scope.consequent-operator",{},declaredLexical(consequent,{},lexRead("source"),{
   source:"occurrence",spelling:literalSpelling({text:["row"],mode:"fold-whitespace",caseFold:true})}));
 const consequentRules=[
  deriveUnary({id:"directive-scope.affirmative-consequent",input:consequentPort,out:selectedConsequent,assign:{},selectedInputs:"left",realize:(_f,x)=>x.value}),
  deriveUnary({id:"directive-scope.sequential-consequent",input:originalSuccessor,out:selectedConsequent,requires:[is(slot(originalSuccessor,"consequent"),true)],assign:{},selectedInputs:"left",realize:(_f,x)=>({range:x.value.sourceRange})})
 ];
 return {language,conditionLeadPort,consequentPort,consequentRules};
}
