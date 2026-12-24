/** An elapsed measure displaces one original civil clock. Do not flatten
 * that base clock to a computed time: its weekday may be on the next day. */
import {boundedPort,deriveBinary,literal,slot} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {AdviceArgumentRole,AdviceRelation} from "../../../types";
import {fixedIntervalMinutes} from "../../../timing-period";
import {eventGovernor} from "./events";
import {originalDuration} from "./period-port";
import {roleEquations,standingTime,type TimingAtom} from "./intersection";
import {timeSlots,type TimeValue} from "./values";
import type {Source} from "../action/terms";
type Anchor={clock:string;source:Source;relation:AdviceRelation};
const relative=boundedPort<{},Anchor>("clock.original-directed-position",{});
function span(a:Source,b:Source){const range={start:a.range.start,end:b.range.end};return {...a,last:b.last,range,text:a.input.slice(range.start,range.end)};}
export function measuredClockRules(point:Port<{readonly kind:TimingAtom;readonly governor:TimingAtom;readonly geometry:import("./clock-domain").Geometry},TimeValue>){
 return [
 deriveBinary({id:"clock.select-original-relation",left:eventGovernor,right:point,out:relative,
   leftRequires:[isOneOf(slot(eventGovernor,"physicalRelation"),"before","after")],rightRequires:[is(slot(point,"kind"),"clock")],
   assign:{},selectedInputs:"both",realize:(_f,h,c)=>({relation:h.value.relation==="before"?AdviceRelation.Before:AdviceRelation.After,source:span(h.value.source,c.value.lexicalSource!),clock:c.value.schedule.timeOfDay![0]})}),
 deriveBinary({id:"clock.displace-original-point",left:originalDuration,right:relative,out:standingTime,
   leftRequires:[is(slot(originalDuration,"basis"),"elapsed"),is(slot(originalDuration,"precision"),"point")],
   assign:roleEquations(k=>literal(k==="position")),selectedInputs:"both",realize:(_f,m,a)=>{
    const magnitude=m.value.magnitude!,s=span(magnitude.source,a.value.source),range=s.range;
    const relation=a.value.relation;
    const minutes=fixedIntervalMinutes(magnitude.value,magnitude.unit)!;
    const schedule={timeOfDay:[a.value.clock],administrationOffsetMinutes:relation===AdviceRelation.Before?-minutes:minutes,sourceRanges:[range]};
    return {schedule,lexicalSource:s,range,slots:timeSlots(schedule),origins:[...m.value.origins,a.value.source.first,a.value.source.last],
      daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,relation,normalized:a.value.clock,quantity:{value:magnitude.value,unit:magnitude.unit},text:s.text,span:range}}]};
   }})
 ];
}
