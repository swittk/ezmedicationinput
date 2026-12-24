import {occurrenceMeasure,unitBasis,type UnitBasis} from "../temporal/period-port";
import {compact,measuredQuotient,periodQuantity,type PeriodTotal} from "../quantity-division/period-total";
import {measuredUnitDimensions} from "../../../utils/units";
import {courseSpan} from "../temporal/treatment-cycle";
import {operationalAction} from "../nominal/procedure-object";
import {discharge} from "../action/discharge";
import {freshActionSlots} from "../action/slot-projection";
import {occupiedOtherObject} from "../preparation/object-role";
import {bindSelectedQuantity} from "../action/quantity";
import type {CourseLanguage} from "../../../localization";
import {getRegisteredSigLocalizations} from "../../../localization-registry";
import {bareInstructionActionVocabulary} from "../../../instruction-action-terminology";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {hardBoundaryPort} from "../program/terminal";
import {keyParts} from "../../domain";
import type {ClinicalAction} from "../action/terms";
import {boundedPort,deriveUnary,deriveBinary,lexicalVocabulary,tokenText,declaredLexical,lexRead,slot,literal,fromLeft,fromRight,oneOf} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {actionSlots,bareMeasure,quantifiedNominal,unmarkedQuantifiedNominal} from "../action/certified-ports";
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
import {doseUnit,occurrenceDuration,runtimeOf,infusate} from "./meaning";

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
const overWord=word("dimensional.runtime-governor",durationWords),label=word("dimensional.rate-label",languages.map(l=>l.rateLabel).concat(languages.map(l=>l.rateRangeLabel))),slash=word("dimensional.rate-per",["/"]);

// This is the registered independent fluid annotation, NOT the rate of
// delivery. Its unit, actual amount and selected recipient remain typed.
const carrierMarker=word("dimensional.carrier-volume-label",languages.map(l=>"; "+l.carrierVolumeLabel));
const labelledCarrier=boundedPort<Empty,LocalNominal>("dimensional.labelled-vehicle",{});
const vehicle=boundedPort<Empty,LocalNominal>("dimensional.carrier-complement",{});


const runtime=boundedPort<{basis:UnitBasis},TimeValue>("dimensional.occurrence-duration",{basis:unitBasis});
const done=boundedPort<{qualified:boolean},CompositionMember>("dimensional.measured-infusion",{qualified:oneOf(false,true)});
/** Only a true fluid numerator can supplement an already measured drug. */
type RatioFacet={dimension:typeof measuredUnitDimensions[number]};
const ratioAxes={dimension:oneOf(...measuredUnitDimensions)};
const rateMeasure=boundedPort<RatioFacet,LocalNominal>("dimensional.labelled-measure",ratioAxes);
const rateDivider=boundedPort<Empty,TimeValue>("dimensional.rate-period",{});
type Rate={numerator:LocalNominal;denominator:TimeValue};
const rate=boundedPort<RatioFacet,Rate>("dimensional.rate-ratio",ratioAxes),appendRate=boundedPort<RatioFacet,Rate>("dimensional.marked-rate",ratioAxes);
const atRate=word("dimensional.rate-marker",["at","@","ที่อัตรา"]);
const lexicalPorts=[inWord,overWord,label,slash,atRate,carrierMarker];
const trailingLabel=boundedPort<Empty,Source>("dimensional.trailing-rate-marker",{});
const flow=boundedPort<Empty,LocalNominal>("dimensional.stated-physical-flow",{}),explicitFlow=boundedPort<Empty,LocalNominal>("dimensional.marked-physical-flow",{});
/** A labelled rate states a ratio, NOT the actual occurrence duration. Only
 * a separately attached runtime can supply the latter, even if numbers match. */
function attachLabel(a:ClinicalAction,r:Rate):CompositionMember{
 const old=a.amount!,timer=old.clinicalQuantity?.administrationDuration,amount=r.numerator.dose!,s=r.denominator.schedule;
 const carrier={value:amount.value!,unit:amount.unit!,...(amount.comparator?{comparator:amount.comparator}:{})},unit=doseUnit(old.unit!);
 const clinical:Clinical={status:"resolved",representation:"dose-with-rate-ratio",numerator:{...carrier,dimension:"volume"},
   denominators:[{value:s.period!,unit:s.periodUnit!,dimension:"time"}],
   ...(old.value!==undefined?{projectedDose:{value:old.value,unit,...(old.comparator?{comparator:old.comparator}:{})}}:{}),
   ...(unit!==carrier.unit?{rateNumerator:carrier}:{}),...(timer?{administrationDuration:timer}:{})};
 const m=publishActionMember({...a,amount:{...old,clinicalQuantity:clinical}});return {...m,key:[...keyParts(m.key),r.numerator.source.first,r.denominator.origins[r.denominator.origins.length-1]],sourceRange:{start:m.sourceRange.start,end:r.denominator.range.end}};
}

const statedAmount={physical:literal("measure"),formUnit:literal(null),ocularPermit:literal(false),quantity:literal(true),basis:literal("unallocatedTotal" as const),runtime:literal(false)};
function asFlow(q:ReturnType<typeof periodQuantity>):LocalNominal {
 const t=q.dose.periodTotal!;
 return {source:q.source,argument:q.argument,dose:{clinicalQuantity:{...t,status:"resolved",representation:"rate-quantity",dailyTotal:undefined}}};
}
const labelledQuotient=boundedPort<Empty,PeriodTotal>("dimensional.stated-period-quantity",{});
const calendarFlow=boundedPort<Empty,LocalNominal>("dimensional.calendar-physical-flow",{});
export const dimensionalGrammar:GrammarFamily={lexicalPorts,phraseRules:[
 // A 24-hour or civil-day total is a flow only for an intrinsically licensed
 // infusion Method or an explicit rate marker; Give alone does not turn a
 // weight-based daily total into a pump rate. The numeric relation is shared.
 ...([false,true] as const).map(minutes=>deriveUnary({id:minutes?"dimensional.quantified-flow/minutes":"dimensional.quantified-flow",input:measuredQuotient,out:flow,requires:[is(slot(measuredQuotient,"sort"),"amount"),
   isOneOf(slot(measuredQuotient,"dimension"),"mass","volume","biologic-activity","weight-adjusted-active"),is(slot(measuredQuotient,"periodUnit"),minutes?FhirPeriodUnit.Minute:FhirPeriodUnit.Hour),...(minutes?[]:[isOneOf(slot(measuredQuotient,"multiplierKind"),"one","other")])],
   assign:{},selectedInputs:"left",realize:(_f,m)=>{const {n,u}=m.value;return asFlow(periodQuantity(n,u.unit.unit,u.unit.period,u.unit.periodUnit,u.source));}})),
 deriveUnary({id:"dimensional.calendar-flow",input:compact,out:calendarFlow,requires:[isOneOf(slot(compact,"dimension"),"mass","volume","biologic-activity","weight-adjusted-active")],assign:{},selectedInputs:"left",realize:(_f,q)=>asFlow(q.value)}),
 ...[flow,calendarFlow].map(input=>deriveBinary({id:input===flow?"dimensional.rate-marker-selects-flow":"dimensional.rate-marker-selects-calendar-flow",left:atRate,right:input,out:explicitFlow,assign:{},selectedInputs:"right",realize:(_f,_h,r)=>r.value})),
 deriveBinary({id:"dimensional.operation-setting",left:operationalAction,right:explicitFlow,out:actionSlots,
  assign:{...freshActionSlots(),...occupiedOtherObject},selectedInputs:"both",realize:(_f,o,q)=>{
   const n=q.value,r=n.source;return discharge({action:o.value},{...n,argument:{role:AdviceArgumentRole.Manner,text:r.text,
     i18n:{en:"at "+r.text,th:"ที่อัตรา "+r.text},span:r.range}},AdviceArgumentRole.Manner).action;}}),
 deriveBinary({id:"dimensional.local-labelled-rate",left:hardBoundaryPort,right:label,out:trailingLabel,leftRequires:[is(slot(hardBoundaryPort,"kind"),"semicolon")],assign:{},selectedInputs:"right",realize:(_f,_b,l)=>l.value}),
 deriveBinary({id:"quantity.labelled-period-quantity",left:trailingLabel,right:measuredQuotient,out:labelledQuotient,rightRequires:[is(slot(measuredQuotient,"sort"),"amount")],
   assign:{},selectedInputs:"right",realize:(_f,_l,r)=>{
    const {n,u}=r.value; return periodQuantity(n,u.unit.unit,u.unit.period,u.unit.periodUnit,u.source);
   }}),
 ...[flow,explicitFlow,calendarFlow].map(input=>deriveBinary({id:"dimensional.select-flow/"+input.id,left:actionSlots,right:input,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"carrierRuntime"),true),...(input===calendarFlow?[is(slot(actionSlots,"durationValence"),"flow")]:[]),isOneOf(slot(actionSlots,"use"),"medication","route-dependent","flow-dependent"),is(slot(actionSlots,"selectedAmount"),false)],assign:{...forwardSlots(),selectedAmount:literal(true),basis:literal("rate")},
   selectedInputs:"both",realize:(_f,h,n)=>bindSelectedQuantity({action:h.value},n.value,"medication")})),
 deriveBinary({id:"dimensional.flow-elapsed-course",left:actionSlots,right:courseSpan,out:actionSlots,weight:1,
   leftRequires:[is(slot(actionSlots,"durationValence"),"flow"),is(slot(actionSlots,"cadence"),false),is(slot(actionSlots,"carrierRuntime"),true),isOneOf(slot(actionSlots,"basis"),"rate","ordinary","carrier"),is(slot(actionSlots,"selectedRuntime"),false)],
   rightRequires:[is(slot(courseSpan,"basis"),"elapsed")],
   assign:{...forwardSlots(),selectedRuntime:literal(true)},selectedInputs:"both",realize:(_f,a,r)=>runtimeOf(a.value,r.value)}),
 deriveBinary({id:"dimensional.govern-carrier",left:inWord,right:bareMeasure,out:vehicle,
   rightRequires:[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_g,v)=>v.value}),
 deriveBinary({id:"dimensional.active-in-vehicle",left:bareMeasure,right:vehicle,out:unmarkedQuantifiedNominal,
   leftRequires:[isOneOf(slot(bareMeasure,"dimension"),"mass","biologic-activity")],assign:{formUnit:fromLeft("formUnit"),ocularPermit:literal(false),quantity:literal(true),basis:literal("carrier"),runtime:literal(true),physical:literal("measure")},selectedInputs:"both",realize:(_f,d,v)=>{
    const n=d.value,last=v.value.source,range={start:n.source.range.start,end:last.range.end};return {...n,infusionVehicle:v.value,dose:{...n.dose!,clinicalQuantity:infusate({drug:n,volume:v.value},undefined)},
     source:{...n.source,last:last.last,range,get text():string{return n.source.input.slice(range.start,range.end)}}};}}),
 deriveBinary({id:"dimensional.labelled-carrier-volume",left:carrierMarker,right:bareMeasure,out:labelledCarrier,
   rightRequires:[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_l,v)=>v.value}),
 deriveBinary({id:"dimensional.select-labelled-vehicle",left:actionSlots,right:labelledCarrier,out:done,
   leftRequires:[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"carrierRuntime"),true),is(slot(actionSlots,"basis"),"ordinary")],
   assign:{qualified:fromLeft("selectedIndication")},selectedInputs:"both",realize:(_f,h,v)=>{
    const a=h.value,volume=v.value,original=a.selectedQuantity!,point=a.amount!.clinicalQuantity?.administrationDuration;
    const member=publishActionMember({...a,amount:{...a.amount!,clinicalQuantity:infusate({drug:original,volume},point)}});
    return {...member,key:[...keyParts(member.key),volume.source.first,volume.source.last],sourceRange:{start:member.sourceRange.start,end:volume.source.range.end}};
   }}),
 deriveBinary({id:"dimensional.label-measure",left:label,right:bareMeasure,out:rateMeasure,
   rightRequires:[is(slot(bareMeasure,"precision"),"point")],assign:{dimension:fromRight("dimension")},selectedInputs:"right",realize:(_f,_l,v)=>v.value}),
 deriveBinary({id:"dimensional.ratio-denominator",left:slash,right:measuredDuration,out:rateDivider,rightRequires:[is(slot(measuredDuration,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_s,t)=>t.value}),
 deriveBinary({id:"dimensional.labelled-ratio",left:rateMeasure,right:rateDivider,out:rate,assign:{dimension:fromLeft("dimension")},selectedInputs:"both",realize:(_f,v,t)=>({numerator:v.value,denominator:t.value})}),
 deriveBinary({id:"dimensional.mark-rate",left:hardBoundaryPort,right:rate,out:appendRate,leftRequires:[is(slot(hardBoundaryPort,"kind"),"semicolon")],assign:{dimension:fromRight("dimension")},selectedInputs:"right",realize:(_f,_b,r)=>r.value}),
 // The same original ratio is a rate for an unfilled medication, or the
 // carrier of an already occupied one; only the latter requires fluid.
 deriveUnary({id:"quantity.labelled-measured-period",input:appendRate,out:labelledQuotient,assign:{},selectedInputs:"left",realize:(_f,x)=>{
    const {numerator:n,denominator:t}=x.value,a=n.dose!,period=t.magnitude!;
    return periodQuantity({value:a.value!,source:n.source},a.unit!,period.value,period.unit,period.source);
 }}),
 deriveUnary({id:"quantity.stated-period-amount",input:labelledQuotient,out:quantifiedNominal,assign:statedAmount,selectedInputs:"left",realize:(_f,q)=>q.value}),
 deriveUnary({id:"dimensional.stated-period-flow",input:labelledQuotient,out:calendarFlow,assign:{},selectedInputs:"left",realize:(_f,q)=>asFlow(q.value)}),
 deriveBinary({id:"dimensional.select-directed-rate",left:actionSlots,right:appendRate,out:done,rightRequires:[is(slot(appendRate,"dimension"),"volume")],
   leftRequires:[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"carrierRuntime"),true),is(slot(actionSlots,"basis"),"ordinary")],assign:{qualified:fromLeft("selectedIndication")},selectedInputs:"both",realize:(_f,a,r)=>attachLabel(a.value,r.value)}),
 deriveBinary({id:"dimensional.runtime",left:overWord,right:occurrenceMeasure,out:runtime,
   assign:{basis:fromRight("basis")},selectedInputs:"both",realize:(_f,g,d)=>({...d.value,range:{start:g.value.range.start,end:d.value.range.end},origins:[g.value.first,...d.value.origins]})}),
 // A neutral medicinal support verb can carry an explicitly elapsed
 // administration duration without implying a specific delivery method,
 // carrier, calculated rate, treatment length, or date of administration.
 deriveBinary({id:"dimensional.neutral-occurrence-duration",left:actionSlots,right:runtime,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"durationValence"),"neutral"),is(slot(actionSlots,"use"),"medication"),is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"basis"),"ordinary"),is(slot(actionSlots,"selectedRuntime"),false)],
   rightRequires:[is(slot(runtime,"basis"),"elapsed")],assign:{...forwardSlots(),selectedRuntime:literal(true)},selectedInputs:"both",realize:(_f,h,t)=>({...h.value,occurrenceTime:occurrenceDuration(t.value)})}),
 // The original administration owns its own runtime. Route, other arguments
 // and Amount remain individually selected; no route-specific word order or
 // duplicate owner can intervene between the eligible Amount and its timer.
 deriveBinary({id:"dimensional.runtime-before-quantity",left:actionSlots,right:runtime,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"selectedRuntime"),false),is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"carrierRuntime"),true),isOneOf(slot(actionSlots,"use"),"medication","route-dependent")],
   assign:{...forwardSlots(),selectedRuntime:literal(true)},selectedInputs:"both",realize:(_f,a,t)=>runtimeOf(a.value,t.value)}),
 deriveBinary({id:"dimensional.fluid-over-time",left:actionSlots,right:runtime,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"selectedRuntime"),false),is(slot(actionSlots,"carrierRuntime"),true),isOneOf(slot(actionSlots,"basis"),"ordinary","carrier")],
   assign:{...forwardSlots(),selectedRuntime:literal(true)},selectedInputs:"both",realize:(_f,h,r)=>runtimeOf(h.value,r.value)}),
 deriveBinary({id:"dimensional.flow-over-time",left:actionSlots,right:runtime,out:actionSlots,
   leftRequires:[is(slot(actionSlots,"basis"),"rate"),is(slot(actionSlots,"selectedRuntime"),false)],assign:{...forwardSlots(),selectedRuntime:literal(true)},
   selectedInputs:"both",realize:(_f,h,r)=>runtimeOf(h.value,r.value)}),
 publishMeasuredMember(done,fromLeft("qualified"))
]};
