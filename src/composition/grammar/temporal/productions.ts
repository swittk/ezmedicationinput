import {term as localTerm} from "../program/term";
import {Administration,Procedure,domainLayout,type TimeDomain,timeDomain,alternativeDomain,compatibleDomains} from "./domain";
import {bindProcedureArguments} from "../procedure/local-time";
import { binary, factoredPort, field, agree, is, port, unary } from "../../kernel";
import { memberPort, markerPort, keyParts, type CompositionMember, type CompositionProgram, type ControlMarker } from "../../domain";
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
interface ChoiceEvidence {readonly prior?:ChoiceEvidence;readonly first?:TimeValue;readonly marker:ControlMarker;readonly last:TimeValue}
interface MarkedChoiceEvidence {readonly tree:ChoiceEvidence;readonly marker:ControlMarker}
const choices=factoredPort<TimeDomain,ChoiceEvidence>("time.choice",domainLayout);
const moreChoices=factoredPort<TimeDomain,MarkedChoiceEvidence>("time.choice.marked",domainLayout);
const alternative=is(field(markerPort,"time.alternative",m=>m.kind==="or"),true);
const pendingAlternative=is(field(marked,"time.alternative",m=>m.marker.kind==="or"),true);
const termSlots=field(termPort,"time.slot-shape",t=>t.slots);
const initialShape=agree(field(marked,"time.slot-shape",x=>x.time.slots),termSlots);
const continuedShape=agree(field(moreChoices,"time.slot-shape",x=>x.slots),termSlots);
/** Discharge a Time slot on the selected clinical constituent. An undosed care
 * instruction may retain its own timing; no rule here supplies a medication
 * or turns a negative instruction into an executable administration. */
type Side="before"|"after";
function admissible(m:CompositionMember,t:TimeDomain,side:Side){
  const owner=m.temporalBoundary?.[side],{head,valence}=m.synsem;
  if(!owner || owner.polarity || owner.modality)return;
  const measured=m.administration?.owner===owner && m.administration.quantity===head.dose;
  const actions=valence.instructionActions;
  const procedural=!m.administration && !head.dose && actions?.length===1 && actions[0]===owner;
  if(!(t.accepts & (measured?Administration:procedural?Procedure:0)))return;
  const existing=head.schedule??m.selectedAction?.localSchedule;
  if(existing && !compatibleDomains(timeDomain(existing,timeSlots(existing)),t))return;
  return {owner,measured,procedural,existing};
}
export function bindTime(m:CompositionMember,t:TimeValue,side:Side):CompositionMember|undefined {
  const selected=admissible(m,timeDomain(t.schedule,t.slots),side);if(!selected)return;
  const {owner,measured,procedural,existing}=selected,{head,valence}=m.synsem;
  // Relative timing references belong to a selected predecessor, never the
  // preceding token or a nominal schedule nearby.
  let schedule:HpsgScheduleFeature=t.schedule;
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
function realizeChoice(m:CompositionMember,tree:ChoiceEvidence,side:Side):CompositionProgram {
  const reversed:ChoiceEvidence[]=[];let at:ChoiceEvidence|undefined=tree;
  while(at){reversed.push(at);at=at.prior;}
  const initial=reversed[reversed.length-1],source=initial.marker.sourceRange,groupId="time-choice-"+source.start+"-"+source.end;
  const members:CompositionMember[]=[],links:CompositionProgram["links"][number][]=[];
  function append(time:TimeValue) {
    // The same domain predicate admitted the selected member for every leaf.
    const selected=bindTime(m,time,side)!;
    members.push({...selected,choice:{groupId,branchId:"branch-"+(members.length+1),...(m.choice?{nested:m.choice}:{})}});
  }
  append(initial.first!);
  for(let i=reversed.length-1;i>=0;i--){
    const e=reversed[i];links.push({from:members.length-1,to:members.length,kind:"alternative",sourceRange:e.marker.sourceRange});append(e.last);
  }
  return {key:[...keyParts(m.key),"time-choice",tree],members,links};
}
function admitChoice(m:CompositionMember,domain:TimeDomain,side:Side){
  const permission=admissible(m,domain,side);if(permission)return {last:null,measured:!!permission.measured,exclusive:true};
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
  binary({id:"time.disjunction",left:marked,right:termPort,out:choices,leftRequires:[pendingAlternative],unify:[initialShape],
    apply:({value:{time}},r)=>alternativeDomain(timeDomain(time.schedule,time.slots),timeDomain(r.value.schedule,r.value.slots)),
    realize:(_d,{value:{time,marker}},r)=>({first:time,marker,last:r.value})}),
  binary({id:"time.continued-choice-marker",left:choices,right:markerPort,out:moreChoices,rightRequires:[alternative],
    apply:t=>t.value,realize:(_d,c,m)=>({tree:c.value,marker:m.value})}),
  binary({id:"time.continued-choice",left:moreChoices,right:termPort,out:choices,unify:[continuedShape],
    apply:(c,r)=>alternativeDomain(c.value,timeDomain(r.value.schedule,r.value.slots)),
    realize:(_d,c,r)=>({prior:c.value.tree,marker:c.value.marker,last:r.value})}),
  unary({id:"time.bound-member",input:timedMemberPort,out:memberPort,apply:m=>m.value}),
  binary({id:"time.postposed",left:memberPort,right:timePort,out:timedMemberPort,apply:(m,t)=>bindTime(m.value,t.value,"after")}),
  binary({id:"time.fronted",left:timePort,right:memberPort,out:timedMemberPort,apply:(t,m)=>bindTime(m.value,t.value,"before")}),
  binary({id:"time.postposed-choice",left:memberPort,right:choices,out:localTerm,apply:(m,t)=>admitChoice(m.value,t.value,"after"),
    realize:(_d,m,t)=>realizeChoice(m.value,t.value,"after")}),
  binary({id:"time.fronted-choice",left:choices,right:memberPort,out:localTerm,apply:(t,m)=>admitChoice(m.value,t.value,"before"),
    realize:(_d,t,m)=>realizeChoice(m.value,t.value,"before")})
];
