import {providerRevision} from "../../../native-callbacks";
import {finiteConditionGuardSurfaces} from "../../../advice-locale-adapter";
import type {ConditionMarkerSurface} from "../../../condition-guard-vocabulary";
import {getInstructionActionLocaleAdapter} from "../../../instruction-locale-providers";
import {medicationConditionLexicalFeatures} from "../../../medication-condition";
import {inferMedicationLocale} from "../../../locale-detection";
import {lexInput} from "../../../lexer/lex";
import type {LexToken} from "../../../lexer/token-types";
import {AdviceRelation} from "../../../types";
import {functionalSource,lexicalVocabulary,tokenText} from "../../bounded";
import type {CompositionSourceContext as Context} from "../../source-context";
import type {Lead} from "./condition";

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
function inputs(locale:string){
 const language=medicationConditionLexicalFeatures(locale),rows=finiteConditionGuardSurfaces(language);
 const prefix=getInstructionActionLocaleAdapter(locale)?.affirmativeAlternativePrefix?.trim();
 return {language,heads:vocabulary(rows??[],r=>r.optionalSpaces?[r.text,r.text.replace(/ /g,"")]:[r.text],locale),
   consequents:vocabulary(prefix?[prefix]:[],text=>[text],locale)};
}
type Sources=ReturnType<typeof inputs>;
const scopes=new WeakMap<Context,Sources>();
const locales=new Map<string,{revision:number;sources:Sources}>();
export function conditionSources(c:Context):Sources{
 const cached=scopes.get(c);if(cached)return cached;
 const locale=c.options?.locale??inferMedicationLocale(c.state.input)??"en";
 let registration=locales.get(locale);
 if(!registration || registration.revision!==providerRevision){
   registration={revision:providerRevision,sources:inputs(locale)};locales.set(locale,registration);
 }
 scopes.set(c,registration.sources);return registration.sources;
}
/** Compare the actual nominated finite words, not the suffix. Whitespace
 * between them belongs to this same occurrence. No search or regex over
 * the remainder at every token; only a declared literal may look ahead. */
function originalSurface(input:string,start:number,end:number,row:ConditionMarkerSurface):boolean{
 let at=start;
 for(const [index,word] of row.text.toLowerCase().split(" ").entries()){
   if(index){
     const prior=at;while(at<end && /\s/u.test(input[at]))at++;
     if(prior===at&&!row.optionalSpaces)return false;
   }
   if(at+word.length>end||input.slice(at,at+word.length).toLowerCase()!==word)return false;
   at+=word.length;
 }
 if(at!==end)return false;
 if(row.english&&row.marker==="if" && (end>=input.length||!(/\s/u.test(input[end]))))return false;
 if(row.following){
   while(at<input.length&&/\s/u.test(input[at]))at++;
   if(!input.startsWith(row.following,at))return false;
 }
 return true;
}
// The locale has one selected marker at an original start. Its finite trie
// inspects at most its actual longest registered spelling; any overlap (e.g.
// Thai short/long variant) retains the longest genuine physical occurrence.
export const leadSource=functionalSource<LexToken,Lead,Context>((tokens,i,c)=>{
 const hits=conditionSources(c).heads.at(tokens,i),input=c.state.input;
 for(let k=hits.length-1;k>=0;k--){
   const h=hits[k],r=h.row.row,start=h.first.sourceStart,end=h.last.sourceEnd;
   if(h.end>c.limit||!originalSurface(input,start,end,r))continue;
   return {end:h.end,row:{relation:r.marker==="unless"?AdviceRelation.Unless:AdviceRelation.If,range:{start,end},
     ...(r.marker==="only-if"?{restrictive:true as const}:{})}};
 }
});
export const consequentSource=functionalSource<LexToken,object,Context>((tokens,i,c)=>{
 for(const m of conditionSources(c).consequents.at(tokens,i)){
   if(m.end<=c.limit && c.state.input.slice(m.first.sourceStart,m.last.sourceEnd).toLowerCase().trim().replace(/\s+/gu," ")===m.row.row.toLowerCase().replace(/\s+/gu," "))
     return {end:m.end,row:m};
 }
});
