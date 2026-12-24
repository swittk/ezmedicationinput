import {originalCopula} from "./copula";
import {offsetMeasure,elapsedDisplacement,displacementQuantity} from "../temporal/elapsed-displacement";
import {timeSlots,type TimeValue} from "../temporal/values";
import {boundedPort,declaredLexical,deriveUnary,fromLeft,oneOf,fromRight,lexRead,deriveBinary,lexicalVocabulary,literal,slot,tokenText} from "../../bounded";
import {is} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import {listAdviceRelationDefinitions} from "../../../relation-terminology";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole as R,type AdviceRelation,type ParseOptions,type MedicationInstructionConceptDefinition} from "../../../types";
import {originalInstructionConceptForms,argumentFromConceptDefinition} from "../../../instruction-concept-terminology";
import {PRODUCT_PURPOSE_MODIFIERS} from "../../../hpsg/lexical-classes";
import {productAttribute,productHead,type ProductHead} from "./event-qualification";
import {originalEventNominalRules} from "./event-occurrence";
import {unclassifiedWords} from "./source";
import {punctuationPort} from "../program/terminal";
import {openActionSlots,lexicalMeasuredHead} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {discharge} from "../action/discharge";
import type {ClinicalAction,Source,LocalNominal} from "../action/terms";

/** An independently registered temporal governor may select an untreated
 * ordinary activity name. The noun is local written advice, never a clock,
 * an elapsed duration or a new prescription. Known typed spans remain with
 * the original meal, clock, course, dose, location or predicate source. */
type Row={directional:boolean;surface:string;words:string[];relation:AdviceRelation};
const rows:Row[]=[];
for(const def of listAdviceRelationDefinitions())if(def.grammar.activityFallback){
 const forms=new Set([...def.actionSurfaces,...def.adviceSurfaces]);
 for(const locale of Object.keys(def.localeLexemes))for(const e of def.localeLexemes[locale]??[])if(!e.onlyBefore?.length)forms.add(e.surface);
 for(const surface of forms){const words=lexVocabulary(surface).map(t=>t.lower);if(words.length)rows.push({surface,words,relation:def.relation,directional:def.relation==="after"||def.relation==="before"});}
}
const table=lexicalVocabulary<Row,Token>(rows,r=>r.words,tokenText<Token>("lower"));
const directionLayout={directional:oneOf(true,false)};
const gov=boundedPort<{directional:boolean},{source:Source;relation:AdviceRelation}>("activity.nominal-governor",directionLayout,declaredLexical<typeof table,{directional:boolean},Source,{source:Source;relation:AdviceRelation}>(table,{directional:lexRead("row","directional")},
 {realize:({match,source})=>({source,relation:match.row.relation})},{source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
export function bindActivity(a:ClinicalAction,operand:LocalNominal):ClinicalAction{
 let {action,selected}=discharge({action:a},operand,R.Activity),relation=selected.relation;
 if(!operand.temporalActivity || relation!=="after"&&relation!=="before")return action;
 // This original noun and governor designate an event, not a known instant.
 // Keep the same argument on the Action; only an actual administration may
 // project this temporal operand into its own recurrence.
 const {source}=operand,{range}=source;
 const m=operand.activityDisplacement;
 if(m)action=discharge({action},{source:m.source,argument:{role:R.Duration,activityOffset:true,text:m.source.text,span:m.source.range,relation,
   quantity:displacementQuantity(m)}},R.Duration).action;
 const schedule={activityTiming:[{relation,activity:operand.temporalActivity,...(m?elapsedDisplacement(m):{})}]};
 const activityTime:TimeValue={range,lexicalSource:source,schedule,slots:timeSlots(schedule),origins:[source.first,source.last],
   daughters:[{sourceRange:range,value:schedule,argument:selected}]};
 return {...action,activityTime};
}
function literalEvent(source:Source):LocalNominal{
 return eventNoun({source,argument:{role:R.Activity,text:source.text,span:source.range}});
}
// A local finite clause can name an activity just as a bare noun can. Its
// written subject/predicate have no independent chart reading. In particular,
// neither a known drug nor a numeric threshold is an unrestricted complement.
const linkedSubject=boundedPort<{},Source>("activity.linked-literal-subject",{});
const governed=boundedPort<{directional:boolean},LocalNominal>("activity.original-governed",directionLayout);
function displaced(n:LocalNominal,t:TimeValue,front:boolean):LocalNominal{
 const m=t.magnitude!,a=front?m.source:n.source,b=front?n.source:m.source,range={start:a.range.start,end:b.range.end};
 return {...n,source:{...a,range,text:a.input.slice(range.start,range.end),last:b.last},activityDisplacement:m};
}
export const activityArgument=boundedPort<{},LocalNominal>("activity.governed-literal",{});
export const frontedActivity=boundedPort<{},LocalNominal>("activity.fronted-argument",{});
function eventNoun(n:LocalNominal):LocalNominal{
 const {argument:a,source:s}=n;
 return {...n,temporalActivity:{text:a.text,sourceLocale:s.sourceLocale,coding:a.coding,i18n:a.i18n}};
}
export function originalActivity(options?:ParseOptions){
 const rows:{surface:string;words:string[];definition:MedicationInstructionConceptDefinition;head:string|null}[]=[];
 for(const x of originalInstructionConceptForms(options))if(x.definition.role===R.Activity&&!x.definition.impliedArgument){
   const words=lexVocabulary(x.surface).map(t=>t.lower);if(words.length)rows.push({...x,words,head:PRODUCT_PURPOSE_MODIFIERS.has(x.definition.code)?x.definition.code:null});}
 const vocab=lexicalVocabulary<typeof rows[number],Token>(rows,x=>x.words,tokenText<Token>("lower"));
 const named=boundedPort<ProductHead,LocalNominal>("activity.original-noun",productHead,declaredLexical<typeof vocab,ProductHead,Source,LocalNominal>(vocab,{head:lexRead("row","head")},
  {realize:({match,source})=>({source,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),span:source.range}})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true}),preference:lexRead("row","definition","code")}));
 const noun=boundedPort<{},LocalNominal>("activity.local-noun",{});
 return {lexicalPorts:[gov,named,productAttribute],phraseRules:[
 ...originalEventNominalRules(named),
 deriveUnary({id:"activity.original-verbal-noun",input:lexicalMeasuredHead,out:noun,requires:[is(slot(lexicalMeasuredHead,"verbalActivity"),true)],assign:{},selectedInputs:"left",
  realize:(_f,h)=>{const {definition:d,source,frame}=h.value;return eventNoun({source,argument:{role:R.Activity,normalized:d.code,text:source.text,span:source.range,
   i18n:{...frame.predicate.i18n,...d.activityI18n,...source.sourceLocale?{[source.sourceLocale]:source.text}:{}}}});}}),
 deriveUnary({id:"activity.fronted",input:activityArgument,out:frontedActivity,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"activity.fronted-comma",left:activityArgument,right:punctuationPort,out:frontedActivity,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"action.select-fronted-activity",left:frontedActivity,right:openActionSlots,out:openActionSlots,rightRequires:[is(slot(openActionSlots,"standingTimeEligible"),true),is(slot(openActionSlots,"selectedActivity"),false)],
  assign:{...forwardSlots(fromRight),selectedActivity:literal(true)},selectedInputs:"both",realize:(_f,n,h)=>bindActivity(h.value,n.value)}),
 deriveUnary({id:"activity.registered-noun",input:named,out:noun,assign:{},selectedInputs:"left",realize:(_f,n)=>eventNoun(n.value)}),
 deriveUnary({id:"activity.unclassified-noun",input:unclassifiedWords,out:noun,assign:{},selectedInputs:"left",realize:(_f,n)=>literalEvent(n.value)}),
 deriveBinary({id:"activity.literal-subject-copula",left:unclassifiedWords,right:originalCopula,out:linkedSubject,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"activity.literal-predicate",left:linkedSubject,right:unclassifiedWords,out:noun,assign:{},selectedInputs:"both",realize:(_f,n,p)=>{
   const a=n.value,b=p.value,range={start:a.range.start,end:b.range.end};
   return literalEvent({...a,last:b.last,range,text:a.input.slice(range.start,range.end)});
 }}),
 deriveBinary({id:"activity.govern-local-nominal",left:gov,right:noun,out:governed,assign:{directional:fromLeft("directional")},selectedInputs:"both",
  realize:(_f,g,n)=>{const h=g.value.source,s=n.value.source,range={start:h.range.start,end:s.range.end};
   return {...n.value,source:{...s,first:h.first,range,text:s.input.slice(range.start,range.end)},governor:h,argument:{...n.value.argument,relation:g.value.relation}};}}),
 deriveUnary({id:"activity.original-argument",input:governed,out:activityArgument,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"activity.displace-before",left:offsetMeasure,right:governed,out:activityArgument,
  rightRequires:[is(slot(governed,"directional"),true)],assign:{},selectedInputs:"both",realize:(_f,t,n)=>displaced(n.value,t.value,true)}),
 deriveBinary({id:"activity.displace-after",left:governed,right:offsetMeasure,out:activityArgument,
  leftRequires:[is(slot(governed,"directional"),true)],assign:{},selectedInputs:"both",realize:(_f,n,t)=>displaced(n.value,t.value,false)}),
 deriveBinary({id:"action.select-local-activity",left:openActionSlots,right:activityArgument,out:openActionSlots,
  leftRequires:[is(slot(openActionSlots,"standingTimeEligible"),true),is(slot(openActionSlots,"selectedActivity"),false)],assign:{...forwardSlots(),selectedActivity:literal(true)},selectedInputs:"both",
  realize:(_f,h,n)=>bindActivity(h.value,n.value)})
]};
}
