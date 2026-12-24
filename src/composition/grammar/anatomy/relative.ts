import {boundedPort,declaredLexical,deriveBinary,deriveUnary,lexicalVocabulary,lexRead,tokenText} from "../../bounded";
import {requiresComplement} from "../../kernel";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {inferMedicationLocale} from "../../../locale-detection";
import {formBodySiteRestriction} from "../../../body-site-grammar";
import {SITE_RELATIVE_MARKERS,SITE_RESTRICTION_PREDICATES,SITE_RESTRICTION_PREDICATE_INTRODUCERS} from "../../../hpsg/lexical-classes";
import {argumentPresentation,type PresentationArgument} from "../../../hpsg/argument-presentation";
import type {BodySiteRestriction,BodySiteRestrictionPredicate,TextRange} from "../../../types";
import {clinicalFindingPort,type Finding} from "../finding";
import type {LocalNominal,Source} from "../action/terms";
import type {GrammarFamily} from "../../family";
const words=(w:string)=>lexVocabulary(w).map(t=>t.lower),fields=tokenText<Token>("lower");
const markerTable=lexicalVocabulary<string,Token>([...SITE_RELATIVE_MARKERS.keys()],words,fields);
const marker=boundedPort<{},Source>("anatomy.relative-marker",{},declaredLexical(markerTable,{},lexRead("source"),{source:"occurrence"}));
const introduces=lexicalVocabulary<typeof SITE_RESTRICTION_PREDICATE_INTRODUCERS[number],Token>(SITE_RESTRICTION_PREDICATE_INTRODUCERS,r=>r.parts,fields);
const intro=boundedPort<{},Source>("anatomy.existential-head",{},declaredLexical(introduces,{},lexRead("source"),{source:"occurrence"}));
const states:{words:string[];lemma:string;form:BodySiteRestrictionPredicate["form"]}[]=[],seen=new Set<string>();
for(const [s,d] of SITE_RESTRICTION_PREDICATES)for(const label of [s,...Object.keys(d.i18n??{}).map(key=>d.i18n?.[key])]){
 if(!label)continue;const w=words(label),key=JSON.stringify([w,d.lemma]);if(!w.length||seen.has(key))continue;seen.add(key);states.push({words:w,lemma:d.lemma,form:d.form});
}
const stateTable=lexicalVocabulary<typeof states[number],Token>(states,r=>r.words,fields);
interface Pred {readonly last:Token;readonly range:TextRange;readonly input:string;readonly selected:BodySiteRestrictionPredicate}
const state=boundedPort<{},Pred>("anatomy.predicate-word",{},declaredLexical<typeof stateTable,{},Source,Pred>(stateTable,{},{
 realize:({match,source})=>({last:source.last,range:source.range,input:source.input,selected:{text:source.text,lemma:match.row.lemma,form:match.row.form,range:source.range}})
},{source:"occurrence",preference:lexRead("row","lemma")}));
const pred=boundedPort<{},Pred>("anatomy.local-predicate",{});
export interface Relative {readonly restriction:BodySiteRestriction;readonly source:Source}
export const relativeClause=boundedPort<{},Relative>("anatomy.relative-clause",{});
requiresComplement(marker);requiresComplement(intro);
function finding(f:Finding,h?:Source):Pred{
 const range=h?{start:h.range.start,end:f.range.end}:f.range;
 return {last:f.origin.last,range,input:f.input,selected:{text:f.input.slice(range.start,range.end),lemma:f.lemma??f.normalized,form:h?"existential":"state",range,...(h?{focusText:f.argument.text}:{})}};
}
export function restricted(base:LocalNominal,r:Relative):LocalNominal{
 const range={start:base.source.range.start,end:r.source.range.end},text=base.source.input.slice(range.start,range.end),a=base.argument;
 const span={start:a.span?.start??range.start,end:range.end},original=base.source.input.slice(span.start,span.end);
 const arg:PresentationArgument={...a,text:original,span,[argumentPresentation]:{kind:"localized-relative",base:a,restriction:r.restriction,sourceLocale:r.source.sourceLocale??base.source.sourceLocale??inferMedicationLocale(original)}};
 return {...base,source:{...base.source,last:r.source.last,range,text},argument:arg,
  site:{...base.site!,range:{start:base.site!.range?.start??range.start,end:range.end},restrictions:[...base.site?.restrictions??[],r.restriction]}};
}
export const relativeGrammar:GrammarFamily={lexicalPorts:[marker,intro,state],phraseRules:[
 deriveUnary({id:"anatomy.state-predicate",input:state,out:pred,assign:{},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveUnary({id:"anatomy.finding-predicate",input:clinicalFindingPort,out:pred,assign:{},selectedInputs:"left",realize:(_f,n)=>finding(n.value)}),
 deriveBinary({id:"anatomy.existential-predicate",left:intro,right:clinicalFindingPort,out:pred,assign:{},selectedInputs:"both",realize:(_f,h,n)=>finding(n.value,h.value)}),
 deriveBinary({id:"anatomy.relative-predication",left:marker,right:pred,out:relativeClause,assign:{},selectedInputs:"both",realize:(_f,m,p)=>{
   const range={start:m.value.range.start,end:p.value.range.end},text=m.value.input.slice(range.start,range.end);
   return {restriction:formBodySiteRestriction(p.value.selected,m.value.range,text),source:{...m.value,range,text,last:p.value.last}};}})
]};
