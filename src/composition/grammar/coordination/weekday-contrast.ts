import type {UnitBasis} from "../temporal/treatment-cycle";
import {selectedUnion,type TimingAtom} from "../temporal/intersection";
import {CALENDAR_COMPLEMENT_DAY_MODIFIERS,CALENDAR_COMPLEMENT_DETERMINERS} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole,FhirDayOfWeek,FhirPeriodUnit} from "../../../types";
import type {CompositionMember,ControlMarker,SelectedTokenSpan,CompositionProgram} from "../../domain";
import {occurrenceSource} from "../../domain";
import {boundedPort,deriveBinary,deriveUnary,declaredLexical,lexRead,literal,fromLeft,fromRight,oneOf,slot} from "../../bounded";
import {is,isOneOf,uninterpretedInterval,type Port} from "../../kernel";
import {calendarOperands,fencedCalendarOperands,namedWeekDomain} from "../temporal/exception";
import {type TimeValue,TimeSlot} from "../temporal/values";
import {realizeOwnedTime} from "../temporal/owned-time";
import {wordTable} from "../temporal/word-ports";
import {listConnector} from "../program/list-connector";
import {clinicalSourceRegion} from "../program/source-region";
import {completeCourse,positiveLocalTerm,selectedMember} from "../program/completion";
import {suppliesOriginalDoseForm} from "../action/form-obligation";
import {actionSlots,completedOrdinaryAmount} from "../action/certified-ports";
import {publishActionMember} from "../action/member";
import type {Source} from "../action/terms";
import {materialize,type Expr} from "./realization";
import {overtCommandRegion} from "./overt-command";
const original=(id:string,terms:ReadonlySet<string>)=>boundedPort<{},Source>(id,{},declaredLexical(wordTable([...terms],s=>s),{},lexRead("source"),{source:"occurrence"}));
const other=original("calendar.original-reference-modifier",CALENDAR_COMPLEMENT_DAY_MODIFIERS);
const det=original("calendar.original-reference-determiner",CALENDAR_COMPLEMENT_DETERMINERS);
export const complementSources=[other,det];
const markedDay=boundedPort<{},Source>("calendar.contrastive-noun",{}),determined=boundedPort<{},Source>("calendar.determined-contrastive-noun",{});
export const otherDays=boundedPort<{},Source>("calendar.other-weekdays",{});
function join(a:Source,b:Source):Source{const range={start:a.range.start,end:b.range.end};return {...a,last:b.last,range,text:a.input.slice(range.start,range.end)};}
export function otherDayNounRules(unit:Port<{original:true;basis:UnitBasis;interval:boolean;implicitSingle:boolean;civilDay:boolean},{unit:FhirPeriodUnit;source:Source}>,governor:Port<{readonly kind:TimingAtom},Source>){return [
 deriveBinary({id:"calendar.other-day-modifier-before",left:other,right:unit,out:markedDay,rightRequires:[is(slot(unit,"civilDay"),true)],assign:{},selectedInputs:"both",realize:(_f,m,d)=>join(m.value,d.value.source)}),
 deriveBinary({id:"calendar.other-day-modifier-after",left:unit,right:other,out:markedDay,leftRequires:[is(slot(unit,"civilDay"),true)],assign:{},selectedInputs:"both",realize:(_f,d,m)=>join(d.value.source,m.value)}),
 deriveUnary({id:"calendar.unmarked-contrastive-day",input:markedDay,out:determined,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"calendar.determined-contrastive-day",left:det,right:markedDay,out:determined,assign:{},selectedInputs:"both",realize:(_f,a,n)=>join(a.value,n.value)}),
 deriveUnary({id:"calendar.bare-day-reference",input:determined,out:otherDays,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"calendar.located-day-reference",left:governor,right:determined,out:otherDays,assign:{},selectedInputs:"both",realize:(_f,p,n)=>join(p.value,n.value)})
];}
export type Remaining={kind:"remainder";ref:Source;tokens:SelectedTokenSpan};
export interface Arm {recipient:(donor?:CompositionMember,days?:TimeValue)=>CompositionMember;completion:Remaining|{kind:"named";rest:NamedPartition};marker?:ControlMarker;start:number;end:number}
export interface NamedPartition {days:TimeValue;arm:Arm;marker:ControlMarker;dayEnd:number}
const needsForm={needsForm:oneOf(false,true)};
export const relativeDayArm=boundedPort<{needsForm:boolean},Arm>("calendar.unbound-measured-reference",needsForm);
export const outstandingDayRef=boundedPort<{needsForm:boolean;introduced:boolean},Arm&{completion:Remaining}>("calendar.selected-unbound-operand",{...needsForm,introduced:oneOf(false,true)});
const review=uninterpretedInterval(boundedPort<{},CompositionProgram>("calendar.ungrounded-weekday-review",{}));
type Qualified={marker:ControlMarker;arm:Arm};
const linked=boundedPort<{needsForm:boolean},Qualified>("calendar.conjoined-reference",needsForm);
type Lead={ref:Source;marker:ControlMarker;tokens:SelectedTokenSpan};
/** The overt relative calendar introduces a contrastive prescription even
 * without "and". It is a genuine grammatical end for a preceding weekday
 * list, never evidence by itself that the following prescription is complete. */
export const contrastiveLead=boundedPort<{},Lead>("calendar.fronted-reference",{});
export const partition=boundedPort<{cadence:boolean;needsForm:boolean},NamedPartition>("calendar.named-contrast",{...needsForm,cadence:oneOf(false,true)});
const wk=[FhirDayOfWeek.Monday,FhirDayOfWeek.Tuesday,FhirDayOfWeek.Wednesday,FhirDayOfWeek.Thursday,FhirDayOfWeek.Friday,FhirDayOfWeek.Saturday,FhirDayOfWeek.Sunday];
function remainder(ref:Source,given:ReadonlySet<FhirDayOfWeek>,antecedents:TimeValue["origins"]):TimeValue{
 const rest=wk.filter(d=>!given.has(d)),range=ref.range;
 // The complement of the complete week must never turn into a free daily
 // schedule. An empty positive set is represented by excluding all actual
 // named weekdays from the underlying civil-day domain.
 const schedule=rest.length?{dayOfWeek:rest,sourceRanges:[range]}:{sourceRanges:[range]};
 return {range,lexicalSource:ref,schedule,...(!rest.length?{calendarRestriction:{excludedWeekdays:wk,localRanges:[range],evidence:[{rule:"calendar.empty-remaining-week",kind:"calendar-exclusion" as const,ranges:[range]}]}}:{}),slots:TimeSlot.Calendar,origins:[ref.first,...antecedents],daughters:[{value:schedule,sourceRange:range,
   argument:{role:AdviceArgumentRole.Time,span:range,text:ref.text}}]};
}
const suffix=overtCommandRegion.suffix;
const eligibleHeading=[...completedOrdinaryAmount,isOneOf(slot(actionSlots,"directiveMode"),"plain","direction"),is(slot(actionSlots,"guard"),"none"),
 is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"calendar"),false),is(slot(actionSlots,"exclusion"),false)];
export const contrastRules=[
 deriveUnary({id:"calendar.open-reference-introduction",input:otherDays,out:contrastiveLead,assign:{},selectedInputs:"left",
  realize:(_f,d)=>({ref:d.value,tokens:{start:d.start,end:d.end},marker:{kind:"boundary" as const,sourceRange:d.value.range,key:[d.value.first]}})}),
 deriveBinary({id:"calendar.conjoined-reference-introduction",left:listConnector,right:otherDays,out:contrastiveLead,leftRequires:[is(slot(listConnector,"op"),"and")],assign:{},selectedInputs:"both",
  realize:(_f,c,d)=>({ref:d.value,tokens:{start:d.start,end:d.end},marker:c.value})}),
 deriveBinary({id:"calendar.fronted-reference-prescription",left:contrastiveLead,right:actionSlots,out:outstandingDayRef,fromRegion:suffix,rightRequires:eligibleHeading,
  assign:{needsForm:literal(false),introduced:literal(true)},selectedInputs:"both",realize:(_f,h,n)=>({marker:h.value.marker,completion:{kind:"remainder" as const,ref:h.value.ref,tokens:h.value.tokens},
   start:h.value.tokens.start,end:n.end,recipient:()=>publishActionMember(n.value)})}),
 deriveBinary({id:"calendar.postposed-reference-prescription",left:actionSlots,right:otherDays,out:outstandingDayRef,fromRegion:suffix,leftRequires:eligibleHeading,
  assign:{needsForm:literal(false),introduced:literal(false)},selectedInputs:"both",realize:(_f,n,r)=>({completion:{kind:"remainder" as const,ref:r.value,tokens:{start:r.start,end:r.end}},start:n.start,end:r.end,recipient:()=>publishActionMember(n.value)})}),
 deriveUnary({id:"calendar.pending-as-operand",input:outstandingDayRef,out:relativeDayArm,requires:[is(slot(outstandingDayRef,"introduced"),false)],assign:{needsForm:fromLeft("needsForm")},selectedInputs:"left",realize:(_f,r)=>r.value}),
 deriveUnary({id:"calendar.introduced-operand",input:outstandingDayRef,out:linked,requires:[is(slot(outstandingDayRef,"introduced"),true)],assign:{needsForm:fromLeft("needsForm")},selectedInputs:"left",realize:(_f,r)=>({marker:r.value.marker!,arm:r.value})}),
 // An entire local prescription with its own amount but no antecedent
 // retains that amount and any original clock for review. This is not
 // an eligible positive term, an unconditional dose, or a source for a
 // subsequent dependent instruction.
 deriveUnary({id:"calendar.retain-ungrounded-prescription",input:outstandingDayRef,out:review,fromRegion:clinicalSourceRegion.through,requires:[is(slot(outstandingDayRef,"needsForm"),false)],assign:{},selectedInputs:"left",realize:(_f,n)=>{
  const arm=n.value,r=arm.completion,m=arm.recipient(),head=m.synsem.head;
  const value:CompositionMember={...m,sourceRange:{start:Math.min(m.sourceRange.start,r.ref.range.start),end:Math.max(m.sourceRange.end,r.ref.range.end)},
   residual:{review:"adjacent",range:r.ref.range,tokens:r.tokens},synsem:{...m.synsem,head:{...head,schedule:{...head.schedule,timingReference:"previous-weekday-complement",sourceRanges:[...head.schedule?.sourceRanges??[],r.ref.range]}}}};
  return selectedMember({start:arm.start,end:arm.end,value});
 }}),
 deriveUnary({id:"calendar.publish-ungrounded-prescription",input:review,out:completeCourse,assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,p)=>p.value}),
 ...[calendarOperands,fencedCalendarOperands].map(p=>deriveUnary({id:"calendar.week-domain/"+p.id,input:p,out:namedWeekDomain,
  requires:[is(slot(p,"kind"),"weekday")],assign:{cadence:literal(false)},selectedInputs:"left",realize:(_f,t)=>t.value})),
 deriveBinary({id:"calendar.conjoined-day-reference",left:listConnector,right:relativeDayArm,out:linked,fromRegion:suffix,leftRequires:[is(slot(listConnector,"op"),"and")],rightRequires:[is(slot(relativeDayArm,"needsForm"),false)],
  assign:{needsForm:literal(false)},selectedInputs:"both",realize:(_f,c,a)=>({marker:c.value,arm:a.value})}),
 deriveUnary({id:"calendar.originally-linked-reference",input:relativeDayArm,out:linked,fromRegion:suffix,requires:[is(slot(relativeDayArm,"needsForm"),true)],assign:{needsForm:literal(true)},selectedInputs:"left",realize:(_f,a)=>({marker:a.value.marker!,arm:a.value})}),
 // Named weekdays and the dependent other-days reference are grammatical
 // daughters. No selected program or lexical history is searched.
 deriveBinary({id:"calendar.antecedent-other-days",left:namedWeekDomain,right:linked,out:partition,fromRegion:suffix,assign:{cadence:fromLeft("cadence"),needsForm:fromRight("needsForm")},selectedInputs:"both",realize:(_f,d,r)=>({...r.value,days:d.value,dayEnd:d.end})}),
 ...[false,true].map(elided=>deriveBinary({id:"calendar.bind-contrasted-prescriptions"+(elided?"/elided-form":""),left:actionSlots,right:partition,out:positiveLocalTerm,fromRegion:clinicalSourceRegion.through,
  rightRequires:[is(slot(partition,"needsForm"),elided)],leftRequires:[...(elided?suppliesOriginalDoseForm:completedOrdinaryAmount),isOneOf(slot(actionSlots,"directiveMode"),"plain","direction"),is(slot(actionSlots,"guard"),"none"),is(slot(actionSlots,"selectedIndication"),false),is(slot(actionSlots,"calendar"),false),is(slot(actionSlots,"exclusion"),false)],
  excludes:{left:{cadence:true},right:{cadence:true}},
  assign:{tail:literal("group")},selectedInputs:"both",realize:(_f,l,r)=>{
   let part=r.value;
   let donor=publishActionMember({...l.value,standingTime:l.value.standingTime?selectedUnion(l.value.standingTime,part.days):part.days});
   let expr:Expr=selectedMember({start:l.start,end:part.dayEnd,value:donor});
   const used=new Set<FhirDayOfWeek>(),roots:Array<TimeValue["origins"][number]>=[];
   // This is the selected grammatical chain of named calendar allocations,
   // not a scan of earlier program members. Charge each source once.
   for(;;){
    for(const day of part.days.schedule.dayOfWeek!)used.add(day);for(const origin of part.days.origins)roots.push(origin);
    const arm=part.arm,p=arm.completion;
    if(p.kind==="named"){
      donor=arm.recipient(donor,p.rest.days);expr={left:expr,marker:part.marker,right:selectedMember({start:arm.start,end:p.rest.dayEnd,value:donor})};
      part=p.rest;continue;
    }
    const rest=remainder(p.ref,used,roots),right=arm.recipient(donor);
    const recipient=realizeOwnedTime(right,rest,occurrenceSource(right.administration!),"administration",{...(rest.calendarRestriction&&!right.synsem.head.schedule?{frequency:1,period:1,periodUnit:FhirPeriodUnit.Day}:{}),...right.synsem.head.schedule,...rest.schedule});
    return materialize({expr:{left:expr,marker:part.marker,right:selectedMember({start:arm.start,end:arm.end,value:recipient})}});
   }
  }}))
];
