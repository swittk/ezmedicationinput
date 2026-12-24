import {governedAnatomicalSite} from "../anatomy/certified-nominal";
import {locatedFinding} from "./located";
import {originalCopula} from "../nominal/copula";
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
import {clinicalFindingPort,findingNoun,predicatedFinding,clinicalPredicate,findingLayout,type FindingFacet,type ClinicalPredicate,type Finding} from "./index";
export type MedicationStateForm=StateSurface;
type Side={side:"before"|"after"|"predicate";presence:boolean;degree:boolean;absent:boolean;plural:boolean};
const formLayout={side:oneOf("before","after","predicate"),presence:oneOf(false,true),degree:oneOf(false,true),absent:oneOf(false,true),plural:oneOf(false,true)};
export type Form={source:Source;wording?:FindingWording;aspect?:FindingAspect;degree?:true};
export const stateForm=boundedPort<Side,Form>("finding.source-state-form",formLayout);
const unlocatedNoun=boundedPort<FindingFacet,Finding>("finding.unlocated-nominal",findingLayout);
const linkedNoun=boundedPort<FindingFacet,Finding>("finding.copular-subject",findingLayout);
const negativeComplement=boundedPort<{known:boolean},ClinicalPredicate>("finding.negative-complement",{known:findingLayout.known});
/** A registered state form with an uncovered nominal has real local
 * clause boundaries, but no interpretable clinical condition or code. */
const unassessedNoun=boundedPort<{},TextRange>("finding.unassessed-noun",{});
export const unassessedState=boundedPort<{finite:boolean},TextRange>("finding.unassessed-state",{finite:oneOf(false,true)});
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
 const rows:Array<Omit<StateSurface,"plural"|"presence"|"degree"|"absent">&{side:Side["side"];tokens:string[];precedingGap:boolean;followingGap:boolean;plural:boolean;presence:boolean;degree:boolean;absent:boolean}>=[];
 const spell=(s:string)=>lexVocabulary(s,{locale}).map(t=>t.lower);
 // A compound affix can surface split at an independently registered
 // affix boundary in connected writing. Enumerate only this vocabulary's
 // real shorter forms, at installation. Every alternative still has to
 // match the exact same whole spelling on the physical source.
 const compactStems=new Set(forms.filter(f=>!f.requiredGap).map(f=>f.surface));
 for(const row of forms){
   const variants=[spell(row.surface)];
   if(!row.requiredGap)for(let i=1;i<row.surface.length;i++){
    const stem=row.surface.slice(0,i);if(!compactStems.has(stem))continue;
    variants.push([...spell(stem),...spell(row.surface.slice(i))]);
   }
   const seen=new Set<string>();
   for(const tokens of variants){
    const key=JSON.stringify(tokens);if(!tokens.length||seen.has(key))continue;seen.add(key);
    const add=(side:Side["side"])=>rows.push({...row,side,plural:row.plural===true,presence:row.presence===true,degree:row.degree===true,absent:row.absent===true,tokens,
      precedingGap:side!=="before"&&row.requiredGap,followingGap:side==="before"&&row.requiredGap});
    add(row.direction);if(row.complement)add("predicate");
   }
 }
 const t=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.tokens,tokenText<Token>("lower"));
 const affix=boundedPort<Side,Form>(id,formLayout,
  declaredLexical<typeof t,Side,Source,Form>(t,{side:lexRead("row","side"),plural:lexRead("row","plural"),presence:lexRead("row","presence"),degree:lexRead("row","degree"),absent:lexRead("row","absent")},{realize:({match,source})=>({source,wording:match.row.wording,aspect:match.row.aspect,degree:match.row.degree||undefined})},{source:"occurrence",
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
 deriveBinary({id:"finding.negated-state",left:stateForm,right:predicatedFinding,out:negativeComplement,
  leftRequires:[is(slot(stateForm,"side"),"before"),is(slot(stateForm,"absent"),true)],rightRequires:[is(slot(predicatedFinding,"presence"),false)],
  assign:{known:fromRight("known")},selectedInputs:"both",realize:(_f,p,n)=>absentFinding(p.value,n.value,true)}),
 deriveUnary({id:"finding.complete-negative-complement",input:negativeComplement,out:clinicalPredicate,assign:{known:fromLeft("known"),variable:literal(false)},selectedInputs:"left",realize:(_f,p)=>p.value}),
 // A positive existential or possession statement can select a negative
 // finding ("you have no fever"). Its scope is still that finding's
 // absence, not an affirmative observation or a negative medication.
 deriveBinary({id:"finding.presence-selects-negative-complement",left:stateForm,right:negativeComplement,out:clinicalPredicate,
   leftRequires:[is(slot(stateForm,"presence"),true),is(slot(stateForm,"side"),"before")],assign:{known:fromRight("known"),variable:literal(false)},selectedInputs:"both",
   realize:(_f,form,body)=>{const p=body.value,range={start:form.value.source.range.start,end:p.range.end},text=p.input.slice(range.start,range.end);
    return {...p,range,text,argument:{...p.argument,span:range,text}};}}),
 deriveBinary({id:"finding.subject-copula",left:clinicalFindingPort,right:originalCopula,out:linkedNoun,assign:{known:fromLeft("known"),source:fromLeft("source")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"finding.predicate-degree",left:linkedNoun,right:stateForm,out:predicatedFinding,rightRequires:[is(slot(stateForm,"side"),"predicate")],
    assign:{known:fromLeft("known"),source:fromLeft("source"),presence:literal(false)},selectedInputs:"both",realize:(_f,n,p)=>predication(p.value,n.value,false)}),
 deriveBinary({id:"finding.absent-state",left:predicatedFinding,right:stateForm,out:clinicalPredicate,
  leftRequires:[is(slot(predicatedFinding,"presence"),false)],rightRequires:[is(slot(stateForm,"side"),"after"),is(slot(stateForm,"absent"),true)],
  assign:{known:fromLeft("known"),variable:literal(false)},selectedInputs:"both",realize:(_f,n,p)=>absentFinding(p.value,n.value,false)}),
 // A degree can describe an original unmatched noun; it still does not
 // create a finding code. A finite subject/state construction is distinct
 // from both a bare unknown term and its purely nominal degree modifier.
 deriveUnary({id:"finding.unknown-nominal",input:unclassifiedWords,out:unassessedNoun,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value.range}),
 ...(["before","after"] as const).map(side=>side==="before"?
  deriveBinary({id:"finding.unassessed-initial-degree",left:stateForm,right:unclassifiedWords,out:unassessedNoun,
   leftRequires:[is(slot(stateForm,"side"),side),is(slot(stateForm,"degree"),true)],assign:{},selectedInputs:"both",realize:(_f,p,n)=>({start:p.value.source.range.start,end:n.value.range.end})}):
  deriveBinary({id:"finding.unassessed-final-degree",left:unclassifiedWords,right:stateForm,out:unassessedNoun,
   rightRequires:[is(slot(stateForm,"side"),side),is(slot(stateForm,"degree"),true)],assign:{},selectedInputs:"both",realize:(_f,n,p)=>({start:n.value.range.start,end:p.value.source.range.end})})),
 deriveUnary({id:"finding.unassessed-nominal-wording",input:unassessedNoun,out:unassessedState,assign:{finite:literal(false)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"finding.unassessed-preposed-state",left:stateForm,right:unassessedNoun,out:unassessedState,
   leftRequires:[is(slot(stateForm,"side"),"before"),is(slot(stateForm,"degree"),false)],assign:{finite:literal(true)},selectedInputs:"both",
   realize:(_f,p,n)=>({start:p.value.source.range.start,end:n.value.end})}),
 deriveBinary({id:"finding.unassessed-postposed-state",left:unassessedNoun,right:stateForm,out:unassessedState,
   rightRequires:[is(slot(stateForm,"side"),"after"),is(slot(stateForm,"degree"),false)],assign:{finite:literal(true)},selectedInputs:"both",
   realize:(_f,n,p)=>({start:n.value.start,end:p.value.source.range.end})}),
 deriveUnary({id:"finding.original-noun",input:clinicalFindingPort,out:unlocatedNoun,assign:{known:fromLeft("known"),source:fromLeft("source")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"finding.preposed-degree",left:stateForm,right:clinicalFindingPort,out:unlocatedNoun,
   leftRequires:[is(slot(stateForm,"side"),"before"),is(slot(stateForm,"degree"),true)],assign:{known:fromRight("known"),source:fromRight("source")},selectedInputs:"both",realize:(_f,p,n)=>predication(p.value,n.value,true)}),
 deriveBinary({id:"finding.postposed-degree",left:clinicalFindingPort,right:stateForm,out:unlocatedNoun,
   rightRequires:[is(slot(stateForm,"side"),"after"),is(slot(stateForm,"degree"),true)],assign:{known:fromLeft("known"),source:fromLeft("source")},selectedInputs:"both",realize:(_f,n,p)=>predication(p.value,n.value,false)}),
 deriveUnary({id:"finding.complete-noun",input:unlocatedNoun,out:findingNoun,assign:{known:fromLeft("known"),source:fromLeft("source")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"finding.governed-location",left:unlocatedNoun,right:governedAnatomicalSite,out:findingNoun,
   // A local, genuinely situated anatomical complement completes the
   // patient's finding before a less specific outer attachment. A directional
   // destination ("to the wound") is not such a complement.
   weight:1,rightRequires:[is(slot(governedAnatomicalSite,"stative"),true)],assign:{known:fromLeft("known"),source:fromLeft("source")},selectedInputs:"both",realize:(_f,n,s)=>locatedFinding(n.value,s.value)}),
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
