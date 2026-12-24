import {finiteAspectForms,type FindingAspect} from "../../../condition-morphology";
import {getInstructionActionLocaleAdapter} from "../../../instruction-locale-providers";
import {registeredStateSurfaces,type StateSurface,type FindingWording} from "../../../condition-state-vocabulary";
import type {MedicationConditionLexicalFeatures} from "../../../medication-condition";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import type {GrammarFamily} from "../../family";
import {boundedPort,declaredLexical,deriveUnary,deriveBinary,fromLeft,fromRight,literal,lexRead,lexicalVocabulary,oneOf,tokenText,slot} from "../../bounded";
import {is} from "../../kernel";
import {unclassifiedWords} from "../nominal/source";
import type {TextRange} from "../../../types";
import {literalSpelling} from "../../lexical-spelling";
import {clinicalFindingPort,findingNoun,predicatedFinding,clinicalPredicate,type ClinicalPredicate,type Finding} from "./index";
export type MedicationStateForm=StateSurface;
type Side={side:"before"|"after";presence:boolean;degree:boolean;absent:boolean;plural:boolean};
const formLayout={side:oneOf("before","after"),presence:oneOf(false,true),degree:oneOf(false,true),absent:oneOf(false,true),plural:oneOf(false,true)};
export type Form={source:Source;wording?:FindingWording;aspect?:FindingAspect;degree?:true};
export const stateForm=boundedPort<Side,Form>("finding.source-state-form",formLayout);
/** A registered state form with an uncovered nominal has real local
 * clause boundaries, but no interpretable clinical condition or code. */
export const unassessedState=boundedPort<{},TextRange>("finding.unassessed-state",{});
export function predication(form:Form,n:Finding,before:boolean,shared=false):Finding{
 const affix=form.source,range=shared?n.range:{start:before?affix.range.start:n.range.start,end:before?n.range.end:affix.range.end},text=n.input.slice(range.start,range.end);
 const labels:Record<string,string>={};
 if(form.wording)for(const locale of Object.keys(form.wording)){
   const noun=n.argument.i18n?.[locale]??(locale==="en"?n.lemma:undefined);if(!noun)continue;
   const [prefix,suffix]=form.wording[locale];
   const head=form.degree&&prefix&&n.lemma&&noun===n.lemma.slice(0,1).toUpperCase()+n.lemma.slice(1)?n.lemma:noun;
   labels[locale]=prefix+head+suffix;
 }
 const argument={...n.argument,text,span:range,...(form.degree?{normalized:n.normalized,components:[{role:"head" as const,text:n.argument.text,coding:n.argument.coding},{role:"qualifier" as const,text:affix.text}]}:{}),...(form.aspect?{aspect:form.aspect,normalized:n.normalized}:{}),...(form.wording?{i18n:labels}:{})};
 return {...n,range,last:before?(n.last??n.origin.last):affix.last,argument,...(form.degree?{qualified:true as const,normalized:text}:{}),state:n.state&&{...n.state,text,...(form.degree?{name:labels.en?.toLowerCase()??text}:{}),...(form.aspect?{name:form.aspect+":"+(n.qualified?n.state.name:(n.lemma??n.state.name))}:{}),...(form.aspect||form.wording?{wording:argument}:{})}};
}
/** The negative is an operator over the whole original finding, not
 * part of a positive lexical label. Its semantic argument remains intact. */
function absentFinding(f:Form,n:Finding,before:boolean):ClinicalPredicate{
 const range={start:before?f.source.range.start:n.range.start,end:before?n.range.end:f.source.range.end};
 const text=n.input.slice(range.start,range.end);
 return {input:n.input,range,text,condition:n.state&&{...n.state,expected:false,text},
   argument:{operator:"not",operands:[n.argument],span:range,text}};
}
/** A source state form selects an actual registered finding exactly once.
 * It cannot consume an arbitrary noun or create an extra administration.
 * Full wording/frames are realized after selection; only the daughter's
 * genuine clinical concept and owner are needed to determine applicability. */
export function registeredFindingForms(locale:string,forms:readonly StateSurface[],id="locale."+locale+".finding-state-form"):GrammarFamily{
 const rows=forms.map(row=>({...row,plural:row.plural===true,presence:row.presence===true,degree:row.degree===true,absent:row.absent===true,tokens:lexVocabulary(row.surface,{locale}).map(t=>t.lower),
    precedingGap:row.direction==="after"&&row.requiredGap,followingGap:row.direction==="before"&&row.requiredGap})).filter(r=>r.tokens.length);
 const t=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.tokens,tokenText<Token>("lower"));
 const affix=boundedPort<Side,Form>(id,formLayout,
  declaredLexical<typeof t,Side,Source,Form>(t,{side:lexRead("row","direction"),plural:lexRead("row","plural"),presence:lexRead("row","presence"),degree:lexRead("row","degree"),absent:lexRead("row","absent")},{realize:({match,source})=>({source,wording:match.row.wording,aspect:match.row.aspect,degree:match.row.degree||undefined})},{source:"occurrence",
  spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true,requirePrecedingGap:{field:["precedingGap"]},requireFollowingGap:{field:["followingGap"]}})}));
 return {lexicalPorts:[affix],phraseRules:[deriveUnary({id:id+".original",input:affix,out:stateForm,assign:{side:fromLeft("side"),plural:fromLeft("plural"),presence:fromLeft("presence"),degree:fromLeft("degree"),absent:fromLeft("absent")},selectedInputs:"left",realize:(_f,r)=>r.value})]};
}
import {providerRevision} from "../../../native-callbacks";
const cache=new WeakMap<MedicationConditionLexicalFeatures,Map<string,{revision:number;family:GrammarFamily}>>();
export function finiteFindingGrammar(features:MedicationConditionLexicalFeatures,locale:string):GrammarFamily{
 let langs=cache.get(features);if(!langs)cache.set(features,langs=new Map());
 const prior=langs.get(locale);if(prior?.revision===providerRevision)return prior.family;
 const aspects=finiteAspectForms(getInstructionActionLocaleAdapter(locale)?.conditionAspects);
 const terms=registeredFindingForms(locale,[...registeredStateSurfaces(features),...aspects,...(features.stateAbsence??[])],"finding.original-finite-state-form");
 const value:GrammarFamily={lexicalPorts:terms.lexicalPorts,phraseRules:[...terms.phraseRules,
 deriveBinary({id:"finding.negated-state",left:stateForm,right:predicatedFinding,out:clinicalPredicate,
  leftRequires:[is(slot(stateForm,"side"),"before"),is(slot(stateForm,"absent"),true)],rightRequires:[is(slot(predicatedFinding,"presence"),false)],
  assign:{known:fromRight("known"),variable:literal(false)},selectedInputs:"both",realize:(_f,p,n)=>absentFinding(p.value,n.value,true)}),
 deriveBinary({id:"finding.absent-state",left:predicatedFinding,right:stateForm,out:clinicalPredicate,
  leftRequires:[is(slot(predicatedFinding,"presence"),false)],rightRequires:[is(slot(stateForm,"side"),"after"),is(slot(stateForm,"absent"),true)],
  assign:{known:fromLeft("known"),variable:literal(false)},selectedInputs:"both",realize:(_f,n,p)=>absentFinding(p.value,n.value,false)}),
 deriveUnary({id:"finding.unknown-nominal",input:unclassifiedWords,out:unassessedState,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value.range}),
 deriveBinary({id:"finding.unassessed-preposed-state",left:stateForm,right:unclassifiedWords,out:unassessedState,
   leftRequires:[is(slot(stateForm,"side"),"before")],assign:{},selectedInputs:"both",
   realize:(_f,p,n)=>({start:p.value.source.range.start,end:n.value.range.end})}),
 deriveBinary({id:"finding.unassessed-postposed-state",left:unclassifiedWords,right:stateForm,out:unassessedState,
   rightRequires:[is(slot(stateForm,"side"),"after")],assign:{},selectedInputs:"both",
   realize:(_f,n,p)=>({start:n.value.range.start,end:p.value.source.range.end})}),
 deriveUnary({id:"finding.original-noun",input:clinicalFindingPort,out:findingNoun,assign:{known:fromLeft("known"),source:fromLeft("source")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"finding.preposed-degree",left:stateForm,right:clinicalFindingPort,out:findingNoun,
   leftRequires:[is(slot(stateForm,"side"),"before"),is(slot(stateForm,"degree"),true)],assign:{known:fromRight("known"),source:fromRight("source")},selectedInputs:"both",realize:(_f,p,n)=>predication(p.value,n.value,true)}),
 deriveBinary({id:"finding.postposed-degree",left:clinicalFindingPort,right:stateForm,out:findingNoun,
   rightRequires:[is(slot(stateForm,"side"),"after"),is(slot(stateForm,"degree"),true)],assign:{known:fromLeft("known"),source:fromLeft("source")},selectedInputs:"both",realize:(_f,n,p)=>predication(p.value,n.value,false)}),
 deriveUnary({id:"finding.nominal-proposition",input:findingNoun,out:predicatedFinding,assign:{known:fromLeft("known"),source:fromLeft("source"),presence:literal(false)},
   selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"finding.preposed-state-morphology",left:stateForm,right:findingNoun,out:predicatedFinding,
   leftRequires:[is(slot(stateForm,"side"),"before"),is(slot(stateForm,"absent"),false),is(slot(stateForm,"degree"),false)],assign:{known:fromRight("known"),source:fromRight("source"),presence:fromLeft("presence")},selectedInputs:"both",
   realize:(_f,p,n)=>predication(p.value,n.value,true)}),
 deriveBinary({id:"finding.postposed-state-morphology",left:findingNoun,right:stateForm,out:predicatedFinding,
   rightRequires:[is(slot(stateForm,"side"),"after"),is(slot(stateForm,"absent"),false),is(slot(stateForm,"degree"),false)],assign:{known:fromLeft("known"),source:fromLeft("source"),presence:fromRight("presence")},selectedInputs:"both",
   realize:(_f,n,p)=>predication(p.value,n.value,false)})
 ]};langs.set(locale,{revision:providerRevision,family:value});return value;
}
