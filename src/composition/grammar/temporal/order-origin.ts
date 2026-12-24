/** A displacement must name its temporal origin.  The elapsed measure itself
 * supplies neither a repeat interval nor a treatment start. */
import {boundedPort,deriveBinary,deriveUnary,literal,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {getAdviceRelationSurfaceForms} from "../../../relation-terminology";
import {AdviceArgumentRole,AdviceRelation,EventTiming} from "../../../types";
import type {Source} from "../action/terms";
import type {TimingAtom} from "./intersection";
import {timeSlots,TimeSlot,type TimeValue} from "./values";
import {originalTimeWord,wordTable} from "./word-ports";
import {bareEvent} from "./events";
import {elapsedPoint} from "./elapsed-point";
import {measuredDuration} from "./period-port";
import {courseStartGovernor,onward} from "./phase-reference";

export const inElapsedGovernor=originalTimeWord<{},Source,string>("elapsed.original-in",{},
 wordTable(getAdviceRelationSurfaceForms(AdviceRelation.In),x=>x),{},(_w,s)=>s).port;
import {originalTreatmentStart,type TreatmentPoint} from "./origin-heading";
type Measure=NonNullable<TimeValue["magnitude"]>;
type Offset={measure:Measure;source:Source};
const elapsed=boundedPort<{},Offset>("elapsed.directed-order-measure",{}),
 fromNow=boundedPort<{},Source>("elapsed.original-order-position",{}),
 start=boundedPort<{},TreatmentPoint>("elapsed.qualified-start",{});
function span(l:Source,r:Source):Source{const range={start:l.range.start,end:r.range.end};return {...l,last:r.last,range,text:l.input.slice(range.start,range.end)};}
function displaced(x:Offset):TreatmentPoint{
 const {unit,value}=x.measure;return {source:x.source,boundary:{anchor:"treatment-start",displacement:{value,unit,code:unit,system:"http://unitsofmeasure.org"}}};
}
function boundary(x:TreatmentPoint,position=false):TimeValue{
 const {source}=x,{range}=source;
 const schedule={...(position?{when:[EventTiming.Immediate]}:{}),sourceRanges:[range]};
 return {lexicalSource:source,range,slots:TimeSlot.Start|timeSlots(schedule),schedule,origins:[source.first,source.last],
  calendarRestriction:{courseStart:x.boundary,localRanges:[range],evidence:[{rule:"elapsed.order-boundary",kind:"course-boundary",ranges:[range]}]},
  daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,text:source.text,span:range,authoredPhrase:true}}]};
}
export function orderOriginRules(out:Port<{readonly kind:TimingAtom},TimeValue>){return [
 deriveBinary({id:"elapsed.in-measure",left:inElapsedGovernor,right:measuredDuration,out:elapsed,
  rightRequires:[is(slot(measuredDuration,"precision"),"point"),is(slot(measuredDuration,"basis"),"elapsed")],assign:{},selectedInputs:"both",realize:(_f,h,m)=>({source:span(h.value,m.value.magnitude!.source),measure:m.value.magnitude!})}),
 deriveUnary({id:"elapsed.after-measure",input:elapsedPoint,out:elapsed,requires:[is(slot(elapsedPoint,"basis"),"elapsed")],
  assign:{},selectedInputs:"left",realize:(_f,v)=>({source:v.value.lexicalSource!,measure:v.value.magnitude!})}),
 deriveBinary({id:"elapsed.explicit-now-origin",left:courseStartGovernor,right:bareEvent,out:fromNow,rightRequires:[is(slot(bareEvent,"immediate"),true)],
  assign:{},selectedInputs:"both",realize:(_f,h,e)=>span(h.value,e.value.lexicalSource!)}),
 deriveBinary({id:"elapsed.delayed-order-position",left:elapsed,right:fromNow,out,assign:{kind:literal("order-point")},selectedInputs:"both",
  realize:(_f,m,e)=>boundary(displaced({...m.value,source:span(m.value.source,e.value)}),true)}),
 deriveBinary({id:"elapsed.start-from/"+elapsed.id,left:courseStartGovernor,right:elapsed,out:start,assign:{},selectedInputs:"both",
  realize:(_f,h,m)=>displaced({...m.value,source:span(h.value,m.value.source)})}),
 deriveUnary({id:"elapsed.from-original-displacement",input:originalTreatmentStart,out:start,requires:[is(slot(originalTreatmentStart,"displaced"),true)],assign:{},selectedInputs:"left",realize:(_f,m)=>m.value}),
 deriveUnary({id:"elapsed.course-onset",input:start,out,assign:{kind:literal("date-start")},selectedInputs:"left",realize:(_f,s)=>boundary(s.value)}),
 deriveBinary({id:"elapsed.onward-onset",left:start,right:onward,out,assign:{kind:literal("date-start")},selectedInputs:"both",
  realize:(_f,s,o)=>boundary({...s.value,source:span(s.value.source,o.value)})})
];}
