import type {CompositionMember,CompositionProgram,SelectedTokenSpan} from "../../domain";
import {TimeSlot,timeSlots} from "../temporal/values";
import {withBoundWithholding} from "./eligibility";
import {projectDoseReference} from "./dose-reference";
import type {Governed} from "./scope-attachment";

/** Distinguish authored administrations at real clocks before projecting a
 * conditional prohibition. A count, maximum, shared course or conflicting
 * positional selector is not independently repeatable on two output rows. */
export function applyPosition(m:CompositionMember,w:Governed,where:SelectedTokenSpan):CompositionProgram{
 const t=w.synsem.valence.instructionWithholding![0].target,s=m.synsem.head.schedule,clocks=s?.timeOfDay;
 const review=()=>projectDoseReference(m,w,true,where);
 if(!s||!clocks?.length||s.unresolvedClock||!m.administration?.owner||timeSlots(s)!==TimeSlot.Clock||t.timeOfDay?.length!==1||
   t.clockWindow||t.incompleteClockWindow||t.when?.length||t.excludedWeekdays?.length||t.excludedDates?.length)return review();
 const clock=t.timeOfDay[0],times=m.synsem.valence.temporal?.constraints;
 if(!times?.length||times.some(x=>x.owner!==m.administration!.owner||x.selectedScope!=="administration"))return review();
 const point=(x:typeof times[number])=>x.coordinatedClock?.clock??(timeSlots(x.value)===TimeSlot.Clock&&!x.value.unresolvedClock&&x.value.timeOfDay?.length===1?x.value.timeOfDay[0]:undefined);
 const supported=new Set<string>();for(const x of times){const value=point(x);if(!value)return review();supported.add(value);}
 if(!clocks.every(c=>supported.has(c))||supported.size!==new Set(clocks).size)return review();
 if(!supported.has(clock)){
  // The schedule and every original selected point agree, so the received
  // instruction remains visible without restricting a different visit.
  const noted=withBoundWithholding(m,w);
  return {key:noted.key,members:[{...noted,tokenSpans:[...m.tokenSpans??[],where]}],links:[]};
 }
 if(supported.size===1)return projectDoseReference(m,w,false,where);
 if(m.synsem.valence.prn||m.synsem.valence.unresolvedAdministrationScope||m.synsem.cont.clinicalAdjunct?.conditionTarget||!m.tokenSpans?.length||times.some(c=>!c.coordinatedClock))return review();
 // The head is shared evidence. Only the matching original clock terms,
 // never the rival lexical clock or its connector, belong in each row.
 const first=times[0].coordinatedClock!,last=times[times.length-1].coordinatedClock!;
 const prefix:SelectedTokenSpan[]=[],suffix:SelectedTokenSpan[]=[];
 for(const r of m.tokenSpans){
  if(r.start<first.start)prefix.push({start:r.start,end:Math.min(first.start,r.end)});
  if(r.end>last.end)suffix.push({start:Math.max(r.start,last.end),end:r.end});
 }

 const narrowed=(selected:boolean)=>{
  const cc=times.filter(x=>(point(x)===clock)===selected);
  const schedule={...s,timeOfDay:clocks.filter(c=>(c===clock)===selected),sourceRanges:cc.map(c=>c.sourceRange)};
  return {...m,tokenSpans:[...prefix,...new Set(cc.map(c=>c.coordinatedClock!)),...suffix],key:[m,cc[0]],synsem:{...m.synsem,head:{...m.synsem.head,schedule},valence:{...m.synsem.valence,temporal:{...m.synsem.valence.temporal,constraints:cc}}}};
 };
 const restricted=projectDoseReference(narrowed(true),w,false,where).members[0];
 const other=narrowed(false),members=clocks[0]===clock?[restricted,other]:[other,restricted];
 // These are positions of one selected prescription, not two newly
 // coordinated instructions requiring an invented source connector.
 return {key:[m,w],members,links:[]};
}
