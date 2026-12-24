/** A change in an observed finding can end the course without disclosing
 * when it happens. The UNTIL relation, not the transition itself, is an instruction
 * on its own medication, not a calendar boundary or a new administration. */
import {outcomeStateTransitions,outcomeSubjects,openEndedCourseEndConditions} from "../../../hpsg/lexical-classes.json";
import {registeredInstructionActionLocaleAdapters} from "../../../instruction-locale-providers";
import {finiteAspectForms} from "../../../condition-morphology";
import {lexInput as spell} from "#stock/spellings";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,lexicalVocabulary,lexRead,literal,fromLeft,fromRight,oneOf,slot,tokenText} from "../../bounded";
import {is,type Port} from "../../kernel";
import {AdviceArgumentRole as R,AdviceRelation as Rel,type AdviceArgument,type MedicationCondition,type ParseOptions,type FhirCoding as Coding} from "../../../types";
import {getAdviceRelationRealizations} from "../../../relation-terminology";
import {joinLocalizedTokens} from "../../../locale-realization";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {clinicalPredicate,findingNoun} from "../finding";
import {TimeSlot,type TimeValue} from "./values";
import type {TimingAtom} from "./intersection";
import {selectedSymptomDefinition} from "../../../symptom-terminology";
import {objectEntries} from "../../../utils/object";
import {until} from "./event-course-boundary";
type Labels=Readonly<Record<string,readonly string[]>>;
type Word={source:Source;labels:Labels;stateLabels:Labels;kind:string};
type State=Extract<MedicationCondition,{kind:"state"}>;
type Subject={source:Source;arg:AdviceArgument;observed?:string;outcomes?:Record<string,Coding>};
type Outcome={source:Source;labels:Record<string,string>;arg:AdviceArgument;observed?:string;coding?:Coding};
function originalSources(options?:ParseOptions){
 const rows:{words:string[];before:boolean;labels:Labels;stateLabels:Labels;kind:string}[]=[];
 for(const change of outcomeStateTransitions){
  const labels:Labels=change.labels,stateLabels:Labels={...labels,...change.stateLabels};
  for(const [locale,forms] of objectEntries(change.sources))for(const f of forms)
    rows.push({words:spell(f,{locale}).map(w=>w.lower),before:false,labels,stateLabels,kind:change.kind});
  for(const [locale,[before,after]] of objectEntries(labels))if(before&&!after)
    rows.push({words:spell(before.trim(),{locale}).map(w=>w.lower),before:true,labels,stateLabels,kind:change.kind});
  if(change.kind==="worsening")for(const provider of registeredInstructionActionLocaleAdapters())
    for(const w of finiteAspectForms(provider.conditionAspects))if(w.aspect==="worsens")
     rows.push({words:spell(w.surface,{locale:provider.locale}).map(t=>t.lower),before:w.direction==="before",labels,stateLabels,kind:change.kind});
 }
 const changes=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const word=boundedPort<{before:boolean},Word>("outcome.original-state-change",{before:oneOf(false,true)},
  declaredLexical<typeof changes,{before:boolean},Source,Word>(changes,{before:lexRead("row","before")},
  {realize:({match,source})=>({source,labels:match.row.labels,stateLabels:match.row.stateLabels,kind:match.row.kind})},{source:"occurrence"}));
 const names:{words:string[];labels:Record<string,string>;outcomes:Record<string,Coding>}[]=[];
 for(const n of outcomeSubjects){
  const outcomes:Record<string,Coding>={};
  // Only independently registered whole outcomes get a code. A finding code
  // is never promoted to "recovery" merely because that finding can resolve.
  for(const definition of openEndedCourseEndConditions)if(definition.kind==="state-change"&&definition.code&&
      n.forms.some(f=>(definition.subjects?.indexOf(f)??-1)>=0)){
    for(const c of outcomeStateTransitions)if(c.sources.en.some(w=>(definition.predicates?.indexOf(w)??-1)>=0))
      outcomes[c.kind]={system:"http://snomed.info/sct",code:definition.code,display:definition.display};
  }
  for(const f of n.forms){
    if(selectedSymptomDefinition(f,options?.symptomMap,options?.prnReasonMap))continue;
    names.push({words:spell(f).map(t=>t.lower),labels:n.labels,outcomes});
  }
 }
 const nt=lexicalVocabulary<typeof names[number],Token>(names,r=>r.words,tokenText<Token>("lower"));
 const generic=boundedPort<{},Subject>("outcome.generic-subject",{},declaredLexical<typeof nt,{},Source,Subject>(nt,{},
  {realize:({match,source})=>({source,outcomes:match.row.outcomes,arg:{role:R.Condition,text:source.text,span:source.range,i18n:match.row.labels}})},{source:"occurrence"}));
 return {word,generic};
}
const observation={known:oneOf(false,true)};
const subject=boundedPort<{known:boolean},Subject>("outcome.selected-subject",observation);
const state=boundedPort<{known:boolean},Outcome>("outcome.clinical-transition",observation);

function combine(a:Source,b:Source):Source{const range={start:a.range.start,end:b.range.end};return {...a,last:b.last,range,text:a.input.slice(range.start,range.end)};}
function applyChange(n:Subject,w:Word,before:boolean):Outcome{
 const source=before?combine(w.source,n.source):combine(n.source,w.source),labels:Record<string,string>={};
 const stateLabels:Record<string,string>={};
 for(const locale in w.labels){const name=n.arg.i18n?.[locale];if(name){
   const [pre,post]=w.labels[locale];labels[locale]=pre+name+post;
   const [left,right]=w.stateLabels[locale];stateLabels[locale]=left+name+right;
 }}
 if(source.sourceLocale)stateLabels[source.sourceLocale]=labels[source.sourceLocale]=source.text;
 const arg:AdviceArgument={role:R.Condition,text:source.text,span:source.range,i18n:stateLabels,
   components:[{role:"head",text:n.arg.text,coding:n.arg.coding},{role:"qualifier",text:w.source.text}]};
 const observed=n.observed&&(w.kind==="worsening"?"worsens":w.kind)+":"+n.observed;
 return {source,labels,arg,coding:n.outcomes?.[w.kind],observed};
}
export function courseOutcomeFamily(out:Port<{readonly kind:TimingAtom},TimeValue>,options?:ParseOptions){
 const {word,generic}=originalSources(options);return {lexicalPorts:[word,generic],phraseRules:[
 deriveUnary({id:"outcome.generic-subject",input:generic,out:subject,assign:{known:literal(false)},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveUnary({id:"outcome.finding-subject",input:findingNoun,out:subject,assign:{known:fromLeft("known")},selectedInputs:"left",realize:(_f,n)=>({arg:n.value.argument,observed:n.value.state&&(n.value.qualified?n.value.state.name:n.value.observationKey??n.value.state.name),source:{...n.value.origin,range:n.value.range,text:n.value.argument.text,last:n.value.last??n.value.origin.last}})}),
 deriveBinary({id:"outcome.subject-changes",left:subject,right:word,out:state,rightRequires:[is(slot(word,"before"),false)],assign:{known:fromLeft("known")},selectedInputs:"both",realize:(_f,n,w)=>applyChange(n.value,w.value,false)}),
 deriveBinary({id:"outcome.change-of-subject",left:word,right:subject,out:state,leftRequires:[is(slot(word,"before"),true)],assign:{known:fromRight("known")},selectedInputs:"both",realize:(_f,w,n)=>applyChange(n.value,w.value,true)}),
 // A coded finding and its actual change make one observable proposition.
 // Neither present pain nor absent pain proves the event "pain resolved".
 deriveUnary({id:"outcome.observed-proposition",input:state,out:clinicalPredicate,requires:[is(slot(state,"known"),true)],
   assign:{known:literal(true),variable:literal(false)},selectedInputs:"left",realize:(_f,r)=>{
    const {source,arg,observed,coding}=r.value,condition:State={kind:"state",name:observed!,expected:true,text:source.text,wording:arg,
      ...(coding?.system&&coding.code?{finding:{...coding,system:coding.system,code:coding.code}}:{})};
    return {input:source.input,range:source.range,text:source.text,argument:arg,condition};
   }}),
 deriveBinary({id:"outcome.course-end",left:until,right:state,out,assign:{kind:literal("date-end")},selectedInputs:"both",realize:(_f,h,n)=>{
   const s=combine(h.value,n.value.source),g=getAdviceRelationRealizations(Rel.Until)!,i18n:Record<string,string>={};
   for(const locale in n.value.labels)if(g[locale])i18n[locale]=joinLocalizedTokens(locale,[g[locale],n.value.labels[locale]]);
   if(s.sourceLocale)i18n[s.sourceLocale]=s.text;
   const schedule={sourceRanges:[s.range]},nonCalendarOutcome={coding:n.value.coding,attachment:"administration" as const,text:s.text,i18n,
     evidence:[{rule:"outcome.course-end",clinicalKind:"course-boundary" as const,spans:[{...s.range,text:s.text}]}]};
   return {range:s.range,lexicalSource:s,origins:[h.value.first,n.value.source.first,s.last],schedule,slots:TimeSlot.End,
     daughters:[{sourceRange:s.range,value:schedule,argument:{...n.value.arg,role:R.Result,relation:Rel.Until,i18n:n.value.labels},nonCalendarOutcome}]};
 }})]};}
