import {measuredQuotient} from "../quantity-division/period-total";
import {quantityExtent} from "../quantity/magnitude";
import {dimension} from "../quantity-division/numeric-values";
import {courseSpan} from "../temporal/treatment-cycle";
import {bindSelectedQuantity} from "../action/quantity";
import type {CourseLanguage} from "../../../localization";
import {getRegisteredSigLocalizations} from "../../../localization-registry";
import {bareInstructionActionVocabulary} from "../../../instruction-action-terminology";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {hardBoundaryPort} from "../program/terminal";
import {keyParts} from "../../domain";
import type {ClinicalAction} from "../action/terms";
import {boundedPort,deriveUnary,deriveBinary,lexicalVocabulary,tokenText,declaredLexical,lexRead,slot,literal,fromLeft,oneOf} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {actionSlots,bareMeasure,unmarkedQuantifiedNominal} from "../action/certified-ports";
import {forwardSlots} from "../action/slot-projection";
import {publishActionMember} from "../action/member";
import {publishMeasuredMember} from "../program/completion";
import {measuredDuration} from "../temporal/certified";
import {timeSlots,type TimeValue} from "../temporal/values";
import type {LocalNominal,Source} from "../action/terms";
import type {CompositionMember} from "../../domain";
import {getAdviceRelationSurfaceForms} from "../../../relation-terminology";
import {AdviceArgumentRole,AdviceRelation,FhirPeriodUnit} from "../../../types";
import {INFUSION_DURATION_LEADS} from "../../../hpsg/lexical-classes";
import type {Token} from "../../../parser-state";
import type {HpsgClinicalQuantityFeature as Clinical} from "../../../hpsg/signature";
import {doseUnit,runtimeOf} from "./meaning";

type Empty=Record<never,never>;
function word(id:string,surfaces:readonly string[]){
 const table=lexicalVocabulary<string,Token>([...new Set(surfaces.filter(Boolean))],w=>lexVocabulary(w.trim()).map(t=>t.lower),tokenText<Token>("lower"));
 return boundedPort<Empty,Source>(id,{},declaredLexical(table,{},lexRead("source"),{source:"occurrence"}));
}
const inWord=word("dimensional.in",getAdviceRelationSurfaceForms(AdviceRelation.In));
const languages:CourseLanguage[]=[];for(const l of getRegisteredSigLocalizations())if(l.course)languages.push(l.course);
const durationWords=[...INFUSION_DURATION_LEADS].filter(x=>x[1].unheaded).map(x=>x[0]);
for(const l of languages)if(l.occurrenceRuntimePrefix)durationWords.push(l.occurrenceRuntimePrefix);
for(const {definition:d} of bareInstructionActionVocabulary())if(d.administrationDurationIntroducers?.length)
 for(const key in d.realizerConfig?.locales){const lang=d.realizerConfig!.locales![key];if(lang?.administrationDurationPrefix)durationWords.push(lang.administrationDurationPrefix); }
const overWord=word("dimensional.runtime-governor",durationWords),label=word("dimensional.rate-label",languages.map(l=>l.rateLabel)),slash=word("dimensional.rate-per",["/"]);

const vehicle=boundedPort<Empty,LocalNominal>("dimensional.carrier-complement",{});


const runtime=boundedPort<Empty,TimeValue>("dimensional.occurrence-duration",{});
const done=boundedPort<{qualified:boolean},CompositionMember>("dimensional.measured-infusion",{qualified:oneOf(false,true)});
const rateMeasure=boundedPort<Empty,LocalNominal>("dimensional.labelled-fluid",{});
const rateDivider=boundedPort<Empty,TimeValue>("dimensional.rate-period",{});
type Rate={volume:LocalNominal;denominator:TimeValue};
const rate=boundedPort<Empty,Rate>("dimensional.rate-ratio",{}),appendRate=boundedPort<Empty,Rate>("dimensional.marked-rate",{});
const atRate=word("dimensional.rate-marker",["at","@"]);
const lexicalPorts=[inWord,overWord,label,slash,atRate];
const trailingLabel=boundedPort<Empty,Source>("dimensional.trailing-rate-marker",{});
const flow=boundedPort<Empty,LocalNominal>("dimensional.stated-physical-flow",{}),explicitFlow=boundedPort<Empty,LocalNominal>("dimensional.marked-physical-flow",{});
/** A labelled rate states a ratio, NOT the actual occurrence duration. Only
 * a separately attached runtime can supply the latter, even if numbers match. */
function attachLabel(a:ClinicalAction,r:Rate):CompositionMember{
 const old=a.amount!,timer=old.clinicalQuantity?.administrationDuration,amount=r.volume.dose!,s=r.denominator.schedule;
 const carrier={value:amount.value!,unit:amount.unit!,...(amount.comparator?{comparator:amount.comparator}:{})},unit=doseUnit(old.unit!);
 const clinical:Clinical={status:"resolved",representation:"dose-with-rate-ratio",numerator:{...carrier,dimension:"volume"},
   denominators:[{value:s.period!,unit:s.periodUnit!,dimension:"time"}],
   ...(old.value!==undefined?{projectedDose:{value:old.value,unit,...(old.comparator?{comparator:old.comparator}:{})}}:{}),
   ...(unit!==carrier.unit?{rateNumerator:carrier}:{}),...(timer?{administrationDuration:timer}:{})};
 const m=publishActionMember({...a,amount:{...old,clinicalQuantity:clinical}});return {...m,key:[...keyParts(m.key),r.volume.source.first,r.denominator.origins[r.denominator.origins.length-1]],sourceRange:{start:m.sourceRange.start,end:r.denominator.range.end}};
}

export const dimensionalGrammar:GrammarFamily={lexicalPorts,phraseRules:[
 deriveUnary({id:"dimensional.quantified-flow",input:measuredQuotient,out:flow,requires:[is(slot(measuredQuotient,"sort"),"amount"),
   isOneOf(slot(measuredQuotient,"dimension"),"mass","volume","biologic-activity"),isOneOf(slot(measuredQuotient,"periodUnit"),FhirPeriodUnit.Minute,FhirPeriodUnit.Hour)],assign:{},selectedInputs:"left",realize:(_f,m)=>{
    const {n,u}=m.value,source=quantityExtent(n.source,u.source.last,"quantity-per-time"),unit=u.unit.unit,weight=unit.endsWith("/kg"),num=weight?unit.slice(0,-3):unit,d=doseUnit(num);
    const numerator=n.range?{range:n.range,unit:d,dimension:dimension(d)}:{value:n.value!,unit:d,dimension:dimension(d)};
    const clinical:Clinical={status:"resolved",representation:"rate-quantity",numerator,denominators:[...(weight?[{value:1,unit:"kg",dimension:"patient-mass" as const}]:[]),{value:u.unit.period,unit:u.unit.periodUnit,dimension:"time"}],...(weight?{requiresPatientWeight:true as const}:{})};
    return {source,argument:{role:AdviceArgumentRole.Amount,text:source.text,span:source.range},dose:{clinicalQuantity:clinical}};
   }}),
 deriveBinary({id:"dimensional.rate-marker-selects-flow",left:atRate,right:flow,out:explicitFlow,assign:{},selectedInputs:"right",realize:(_f,_h,r)=>r.value}),
 deriveBinary({id:"dimensional.local-labelled-rate",left:hardBoundaryPort,right:label,out:trailingLabel,leftRequires:[is(slot(hardBoundaryPort,"kind"),"semicolon")],assign:{},selectedInputs:"right",realize:(_f,_b,l)=>l.value}),
 deriveBinary({id:"dimensional.label-selects-flow",left:trailingLabel,right:flow,out:explicitFlow,assign:{},selectedInputs:"right",realize:(_f,_l,r)=>r.value}),
 ...[flow,explicitFlow].map(input=>deriveBinary({id:"dimensional.select-flow/"+input.id,left:actionSlots,right:input,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"carrierRuntime"),true),isOneOf(slot(actionSlots,"use"),"medication","route-dependent"),is(slot(actionSlots,"selectedAmount"),false)],assign:{...forwardSlots(),selectedAmount:literal(true),basis:literal("rate")},
   selectedInputs:"both",realize:(_f,h,n)=>bindSelectedQuantity({action:h.value},n.value,"medication")})),
 deriveBinary({id:"dimensional.flow-elapsed-course",left:actionSlots,right:courseSpan,out:actionSlots,weight:1,
   leftRequires:[is(slot(actionSlots,"elapsedFor"),true),is(slot(actionSlots,"basis"),"rate"),is(slot(actionSlots,"selectedRuntime"),false)],
   rightRequires:[is(slot(courseSpan,"basis"),"elapsed"),is(slot(courseSpan,"precision"),"point")],
   assign:{...forwardSlots(),selectedRuntime:literal(true)},selectedInputs:"both",realize:(_f,a,r)=>runtimeOf(a.value,r.value)}),
 deriveBinary({id:"dimensional.govern-carrier",left:inWord,right:bareMeasure,out:vehicle,
   rightRequires:[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_g,v)=>v.value}),
 deriveBinary({id:"dimensional.active-in-vehicle",left:bareMeasure,right:vehicle,out:unmarkedQuantifiedNominal,
   leftRequires:[isOneOf(slot(bareMeasure,"dimension"),"mass","biologic-activity")],assign:{formUnit:fromLeft("formUnit"),ocularPermit:literal(false),quantity:literal(true),basis:literal("carrier"),runtime:literal(true)},selectedInputs:"both",realize:(_f,d,v)=>{
    const n=d.value,last=v.value.source,range={start:n.source.range.start,end:last.range.end};return {...n,infusionVehicle:v.value,
     source:{...n.source,last:last.last,range,get text():string{return n.source.input.slice(range.start,range.end)}}};}}),
 deriveBinary({id:"dimensional.label-volume",left:label,right:bareMeasure,out:rateMeasure,
   rightRequires:[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_l,v)=>v.value}),
 deriveBinary({id:"dimensional.ratio-denominator",left:slash,right:measuredDuration,out:rateDivider,rightRequires:[is(slot(measuredDuration,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_s,t)=>t.value}),
 deriveBinary({id:"dimensional.labelled-ratio",left:rateMeasure,right:rateDivider,out:rate,assign:{},selectedInputs:"both",realize:(_f,v,t)=>({volume:v.value,denominator:t.value})}),
 deriveBinary({id:"dimensional.mark-rate",left:hardBoundaryPort,right:rate,out:appendRate,leftRequires:[is(slot(hardBoundaryPort,"kind"),"semicolon")],assign:{},selectedInputs:"right",realize:(_f,_b,r)=>r.value}),
 deriveBinary({id:"dimensional.select-directed-rate",left:actionSlots,right:appendRate,out:done,
   leftRequires:[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"carrierRuntime"),true),is(slot(actionSlots,"basis"),"ordinary")],assign:{qualified:fromLeft("selectedIndication")},selectedInputs:"both",realize:(_f,a,r)=>attachLabel(a.value,r.value)}),
 deriveBinary({id:"dimensional.runtime",left:overWord,right:measuredDuration,out:runtime,
   rightRequires:[is(slot(measuredDuration,"precision"),"point")],assign:{},selectedInputs:"both",realize:(_f,g,d)=>({...d.value,range:{start:g.value.range.start,end:d.value.range.end},origins:[g.value.first,...d.value.origins]})}),
 // The original administration owns its own runtime. Route, other arguments
 // and Amount remain individually selected; no route-specific word order or
 // duplicate owner can intervene between the eligible Amount and its timer.
 deriveBinary({id:"dimensional.runtime-before-quantity",left:actionSlots,right:runtime,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"selectedRuntime"),false),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"carrierRuntime"),true),isOneOf(slot(actionSlots,"use"),"medication","route-dependent")],
   assign:{...forwardSlots(),selectedRuntime:literal(true)},selectedInputs:"both",realize:(_f,a,t)=>runtimeOf(a.value,t.value)}),
 deriveBinary({id:"dimensional.fluid-over-time",left:actionSlots,right:runtime,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"selectedRuntime"),false),is(slot(actionSlots,"carrierRuntime"),true),isOneOf(slot(actionSlots,"basis"),"ordinary","carrier")],
   assign:{...forwardSlots(),selectedRuntime:literal(true),basis:literal("ordinary")},selectedInputs:"both",realize:(_f,h,r)=>runtimeOf(h.value,r.value)}),
 deriveBinary({id:"dimensional.flow-over-time",left:actionSlots,right:runtime,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"basis"),"rate"),is(slot(actionSlots,"selectedRuntime"),false)],assign:{...forwardSlots(),selectedRuntime:literal(true)},
   selectedInputs:"both",realize:(_f,h,r)=>runtimeOf(h.value,r.value)}),
 publishMeasuredMember(done,fromLeft("qualified"))
]};
