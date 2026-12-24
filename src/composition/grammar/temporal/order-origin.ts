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
import {bareEvent,eventGovernor} from "./events";
import {elapsedPoint} from "./elapsed-point";
import {measuredDuration} from "./period-port";
import {courseStartGovernor,onward,treatmentOriginName} from "./phase-reference";

export const inElapsedGovernor=originalTimeWord<{},Source,string>("elapsed.original-in",{},
 wordTable(getAdviceRelationSurfaceForms(AdviceRelation.In),x=>x),{},(_w,s)=>s).port;
type Measure=NonNullable<TimeValue["magnitude"]>;
type Offset={measure:Measure;source:Source};
const elapsed=boundedPort<{},Offset>("elapsed.directed-order-measure",{}),
 fromNow=boundedPort<{},Source>("elapsed.original-order-position",{}),
 afterStart=boundedPort<{},Source>("elapsed.after-original-order",{}),
 relative=boundedPort<{},Offset>("elapsed.named-origin-displacement",{}),
 start=boundedPort<{},Offset>("elapsed.qualified-start",{});
function span(l:Source,r:Source):Source{const range={start:l.range.start,end:r.range.end};return {...l,last:r.last,range,text:l.input.slice(range.start,range.end)};}
function boundary(x:Offset,position=false):TimeValue{
 const {source,measure:{unit,value}}=x,{range}=source;
 const schedule={...(position?{when:[EventTiming.Immediate]}:{}),sourceRanges:[range]};
 const displacement={value,unit,code:unit,system:"http://unitsofmeasure.org"};
 return {lexicalSource:source,range,slots:TimeSlot.Start|timeSlots(schedule),schedule,origins:[source.first,source.last],
  calendarRestriction:{courseStart:{anchor:"treatment-start",displacement},localRanges:[range],evidence:[{rule:"elapsed.order-boundary",kind:"course-boundary",ranges:[range]}]},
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
  realize:(_f,m,e)=>boundary({...m.value,source:span(m.value.source,e.value)},true)}),
 deriveBinary({id:"elapsed.treatment-start-after",left:eventGovernor,right:treatmentOriginName,out:afterStart,
  leftRequires:[is(slot(eventGovernor,"physicalRelation"),"after")],assign:{},selectedInputs:"both",realize:(_f,h,n)=>span(h.value.source,n.value)}),
 deriveBinary({id:"elapsed.measured-from-treatment",left:measuredDuration,right:afterStart,out:relative,
  leftRequires:[is(slot(measuredDuration,"precision"),"point"),is(slot(measuredDuration,"basis"),"elapsed")],assign:{},selectedInputs:"both",
  realize:(_f,m,n)=>({measure:m.value.magnitude!,source:span(m.value.magnitude!.source,n.value)})}),
 ...[elapsed,relative].map(p=>deriveBinary({id:"elapsed.start-from/"+p.id,left:courseStartGovernor,right:p,out:start,assign:{},selectedInputs:"both",
  realize:(_f,h,m)=>({...m.value,source:span(h.value,m.value.source)})})),
 deriveUnary({id:"elapsed.course-onset",input:start,out,assign:{kind:literal("date-start")},selectedInputs:"left",realize:(_f,s)=>boundary(s.value)}),
 deriveBinary({id:"elapsed.onward-onset",left:start,right:onward,out,assign:{kind:literal("date-start")},selectedInputs:"both",
  realize:(_f,s,o)=>boundary({...s.value,source:span(s.value.source,o.value)})})
];}
