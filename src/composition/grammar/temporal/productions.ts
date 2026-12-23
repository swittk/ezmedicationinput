import {bindProcedureArguments} from "../procedure/local-time";
import { binary, port, unary, type KeyPart } from "../../kernel";
import { memberPort, closedProgramPort, markerPort, keyParts, type CompositionMember, type CompositionProgram, type ControlMarker } from "../../domain";
import { eventTimingForRelation } from "../../../hpsg/lexical-classes";
import type { AdviceRelation, TextRange } from "../../../types";
import { timedMemberPort,TimeSlot,timeSlots, timeMeet, timeConjunct, type TimeValue } from "./values";
import type { HpsgScheduleFeature } from "../../../hpsg/signature";

export interface PositionMarker { readonly source:object; readonly range:TextRange; readonly accepts:number; readonly relation?:AdviceRelation.Before|AdviceRelation.After|AdviceRelation.With }
export const positionMarkerPort=port<PositionMarker>("time.position-preposition", p=>[p.source,p.accepts,p.relation??null]);
export const countIntroduction=port<{readonly source:object;readonly range:TextRange}>("time.count-introducer",x=>[x.source]);
export const timeAtomPort=port<TimeValue>("time.atom", t=>t.origins);
export const termPort=port<TimeValue>("time.term",t=>t.origins);
export const timePort=port<TimeValue>("time.expression", t=>t.origins);
interface MarkedTime {time:TimeValue; marker:ControlMarker}
const marked=port<MarkedTime>("time.marked",t=>[...t.time.origins,...keyParts(t.marker.key)]);
interface ExclusiveTimes { members: readonly TimeValue[]; markers: readonly ControlMarker[]; key:readonly KeyPart[] }
const choices=port<ExclusiveTimes>("time.choice",t=>t.key);
interface MarkedChoices { times:ExclusiveTimes; marker:ControlMarker }
const moreChoices=port<MarkedChoices>("time.choice.marked",t=>[...t.times.key,...keyParts(t.marker.key)]);

/** Discharge a Time slot on the selected clinical constituent. An undosed care
 * instruction may retain its own timing; no rule here supplies a medication
 * or turns a negative instruction into an executable administration. */
type Side="before"|"after";
export function bindTime(m:CompositionMember,t:TimeValue,side:Side):CompositionMember|undefined {
  const {head,valence}=m.synsem;
  // Only the original Action still exposed on this side can own this Time.
  // An interior dose surviving a grouped instruction is not a receiving port.
  const owner=m.temporalBoundary?.[side];
  if(!owner || owner.polarity || owner.modality) return;
  const measured=m.administration?.owner===owner && m.administration.quantity===head.dose;
  // Procedure Time can be carried on the member's schedule only when this
  // single undosed procedure is its head; a compound keeps it on that Action.
  const actions=valence.instructionActions;
  const procedural=!m.administration && !head.dose && actions?.length===1 && actions[0]===owner;
  if(!measured && !procedural || t.schedule.attachmentClass==="procedure" && !procedural ||
     t.schedule.attachmentClass==="administration" && !measured) return;
  // Relative timing references belong to a selected predecessor, never the
  // preceding token or a nominal schedule nearby.
  let schedule:HpsgScheduleFeature=t.schedule;
  const existing=head.schedule??m.selectedAction?.localSchedule;
  if (existing) {
    const current:TimeValue={schedule:existing,slots:timeSlots(existing),
      range:m.sourceRange,origins:keyParts(m.key)};
    const both=timeMeet(current,t); if(!both)return;
    schedule=both.schedule;
  }
  const start=Math.min(m.sourceRange.start,t.range.start),end=Math.max(m.sourceRange.end,t.range.end);
  if(procedural && t.daughters?.length){
    let covered=0;
    for(const d of t.daughters)covered|=timeSlots(d.value);
    if(covered===t.slots){
      const closed=bindProcedureArguments(m,t.daughters.map(d=>d.argument),{start,end},schedule);
      if(closed)return closed;
    }
  }
  const {temporal}=valence;
  // A procedure time is explicitly selected by that Action. It never lends
  // this schedule to a neighboring drug, even when the frame text is equal.
  const selectedScope=measured?"administration" as const:"procedure" as const;
  const constraints=t.daughters?.map(d=>({...d,owner,selectedScope}))??[{value:t.schedule,sourceRange:t.range,owner,selectedScope}];
  return {...m,key:[...keyParts(m.key),...t.origins],sourceRange:{start,end},
    synsem:{...m.synsem,head:{...head,schedule:measured?schedule:{...schedule,attachmentClass:"procedure"}},
      valence:{...valence,temporal:{...temporal,constraints:[...(temporal?.constraints??[]),...constraints]}}}};
}
function bindChoices(m:CompositionMember,c:ExclusiveTimes,side:Side):CompositionProgram|undefined {
  const first=c.markers[0],groupId="time-choice-"+first.sourceRange.start+"-"+first.sourceRange.end, members=[];
  for(let i=0;i<c.members.length;i++){
    const time=c.members[i],selected=bindTime(m,time,side); if(!selected)return;
    members.push({...selected,choice:{groupId,branchId:"branch-"+(i+1),...(m.choice?{nested:m.choice}:{})}});
  }
  const links=c.markers.map((marker,i)=>({from:i,to:i+1,kind:"alternative" as const,sourceRange:marker.sourceRange}));
  return {key:[...keyParts(m.key),"time-choice",...c.key],members,links};
}
export const temporalRules=[
  binary({id:"time.introduced-count-limit",left:countIntroduction,right:timeAtomPort,out:termPort,
    apply:({value:i},{value:t})=>t.schedule.countMax!==undefined && t.slots===TimeSlot.Count?
      {...t,range:{start:i.range.start,end:t.range.end},origins:[i.source,...t.origins]}:undefined}),
  unary({id:"time.lexical-term",input:timeAtomPort,out:termPort,apply:t=>t.value}),
  // A punctuation-separated ceiling is an adjunct, not an independent
  // administration and not a second clock or an ordinary interval.
  binary({id:"time.separated-ceiling",left:markerPort,right:termPort,out:termPort,
    apply:(m,t)=>m.value.kind==="boundary" && !m.value.terminal &&
      (t.value.slots===TimeSlot.OccurrenceLimit || t.value.slots===TimeSlot.DoseLimit) ?
      {...t.value,range:{start:m.value.sourceRange.start,end:t.value.range.end},origins:[...keyParts(m.value.key),...t.value.origins]}:undefined}),
  binary({id:"time.position-complement",left:positionMarkerPort,right:timeAtomPort,out:termPort,
    apply:({value:p},{value:t})=>{
      if(!t.slots || (t.slots & ~p.accepts))return;
      let schedule=t.schedule;
      if(p.relation){
        const when=t.schedule.when;if(when?.length!==1)return;
        const event=eventTimingForRelation({timing:when[0],length:1},t.eventHead,p.relation);
        if(!event)return;
        schedule={...t.schedule,when:[event.timing]};
      }
      return {...t,schedule,range:{start:p.range.start,end:t.range.end},origins:[p.source,...t.origins]};
    }}),
  unary({id:"time.atom",input:termPort,out:timePort,apply:a=>a.value}),
  binary({id:"time.intersection",left:timePort,right:termPort,out:timePort,apply:(a,b)=>timeMeet(a.value,b.value)}),
  binary({id:"time.coordinator",left:timePort,right:markerPort,out:marked,
    apply:(t,m)=>m.value.kind==="or"||m.value.kind==="and"||m.value.listDelimiter ? {time:t.value,marker:m.value}:undefined}),
  binary({id:"time.coordination",left:marked,right:termPort,out:timePort,
    apply:({value:{time,marker}},r)=>marker.kind==="and" ? timeConjunct(time,r.value,marker) :
      marker.listDelimiter ? timeMeet(time,r.value):undefined}),
  binary({id:"time.disjunction",left:marked,right:termPort,out:choices,
    apply:({value:{time,marker}},r)=>marker.kind==="or" && time.slots===r.value.slots ?
      {members:[time,r.value],markers:[marker],key:[...time.origins,...keyParts(marker.key),...r.value.origins]}:undefined}),
  binary({id:"time.continued-choice-marker",left:choices,right:markerPort,out:moreChoices,
    apply:(t,m)=>m.value.kind==="or"?{times:t.value,marker:m.value}:undefined}),
  binary({id:"time.continued-choice",left:moreChoices,right:termPort,out:choices,
    apply:({value:{times,marker}},r)=>times.members[0].slots===r.value.slots?
      {members:[...times.members,r.value],markers:[...times.markers,marker],key:[...times.key,...keyParts(marker.key),...r.value.origins]}:undefined}),
  unary({id:"time.bound-member",input:timedMemberPort,out:memberPort,apply:m=>m.value}),
  binary({id:"time.postposed",left:memberPort,right:timePort,out:timedMemberPort,apply:(m,t)=>bindTime(m.value,t.value,"after")}),
  binary({id:"time.fronted",left:timePort,right:memberPort,out:timedMemberPort,apply:(t,m)=>bindTime(m.value,t.value,"before")}),
  binary({id:"time.postposed-choice",left:memberPort,right:choices,out:closedProgramPort,apply:(m,t)=>bindChoices(m.value,t.value,"after")}),
  binary({id:"time.fronted-choice",left:choices,right:memberPort,out:closedProgramPort,apply:(t,m)=>bindChoices(m.value,t.value,"before")})
];
