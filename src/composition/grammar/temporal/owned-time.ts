import {preserveSelectedActionOrigin} from "../../../action-origin";
import {conflictingDailyCadence,dailyEventCountConflict,dailyClockCountConflict} from "../../../timing-summary";
import {selectCalendarRestriction} from "../../../hpsg/calendar-restriction";
import {type CompositionMember,keyParts} from "../../domain";
import type {AdviceFrame,AdviceArgument} from "../../../types";
import {bindProcedureArguments} from "../procedure/local-time";
import {TimeSlot,selectedLocalTimeArgument,timeSlots,type TimeValue} from "./values";
import type {HpsgScheduleFeature,HpsgInstructionFeature} from "../../../hpsg/signature";

/** A numeric date membership can filter arbitrary cadence. An ordinal weekday
 * specifically requires a monthly calendar basis. Do not flatten a competing
 * intraday frequency into ordinary weekly visits. Unsupported products retain
 * their typed original evidence through the existing unresolved-schedule port. */
function selectedSchedule(t:TimeValue):HpsgScheduleFeature{
 const s=t.schedule,b=t.calendarBasis;
 if(!b)return t.defaultCadence&&!(t.slots&TimeSlot.Cadence)?{...t.defaultCadence,...s}:s;
 const explicit=!b.obligatoryDays&&!!(t.slots&TimeSlot.Cadence);
 const visits=((s.timeOfDay?.length??0)+(s.when?.length??0)||1)*(b.obligatoryDays??1);
 // A calendar period with two independently selected visits can express
 // those two visits on its one selected day, but cannot invent their clocks.
 const count=s.frequency??1,period=s.period,unit=s.periodUnit;
 const local=unit==="d"&&period===1;
 const same=unit===b.cadence.periodUnit&&period===b.cadence.period;
 if(explicit&&(!local&&!same||s.periodMax!==undefined||s.frequencyMax!==undefined||count!==visits))
   return {...s,unresolvedCalendar:t.range};
 const cadence=b.cadence;
 return {...s,...cadence,frequency:visits,timingCode:visits===1?cadence.timingCode:undefined,boundsStart:s.boundsStart??b.firstDate};
}
/** Pure chosen-proof realization: the accepted argument is attached once to
 * its exact source owner. This cannot admit a branch or inspect another path. */
export function realizeOwnedTime(m:CompositionMember,t:TimeValue,owner:AdviceFrame|AdviceArgument,selectedScope:"administration"|"procedure",schedule=selectedSchedule(t)):CompositionMember {
 // A review note can report the existing count/position conflict. If the
 // selected positions do not account for it, the original note is still
 // unresolved, not permission to turn its abbreviation into a schedule.
 const review=t.daughters?.find(d=>d.reviewRange);
 if(review&&!dailyEventCountConflict(schedule,schedule.timingCode,schedule.when,schedule.timeOfDay)&&
    !dailyClockCountConflict(schedule,schedule.timingCode,schedule.timeOfDay,schedule.when,schedule.dayOfMonth))
  schedule={...schedule,unresolvedClock:review.reviewRange};
 // A permitted window says where a visit can land, not where it does.
 // A bare calendar filter has no intraday appointment. Keep both original
 // constraints visible for review rather than publishing a date-only visit
 // at midnight outside its own window. An actual cadence or position
 // selected on this very administration supplies independent evidence.
 if(selectedScope==="administration" && schedule.clockWindow &&
    (timeSlots(schedule)&TimeSlot.Calendar) && !(timeSlots(schedule)&(TimeSlot.Cadence|TimeSlot.Clock|TimeSlot.Anchor))){
   const represented=(t.daughters??[]).filter(d=>{
     const roles=timeSlots(d.value);
     return roles!==0 && !(roles&~(TimeSlot.Window|TimeSlot.Calendar));
   }).map(d=>d.sourceRange);
   schedule={...schedule,unplacedWindowVisit:{represented}};
 }
 const {head,valence}=m.synsem,{temporal}=valence,start=Math.min(m.sourceRange.start,t.range.start),end=Math.max(m.sourceRange.end,t.range.end);
 // A selected procedural duration is a real argument of its original care
 // Action. A duration on an administered drug remains a regimen constraint.
 // Only move the typed daughters if they describe the complete selected scope.
 if(!t.calendarRestriction&&selectedScope==="procedure"&&m.selectedAction?.frame===owner&&t.daughters?.length){
   let covered=0;for(const d of t.daughters)covered|=d.nonCalendarOutcome?TimeSlot.End:timeSlots(d.value);
   if(covered===t.slots){
     const local=bindProcedureArguments(m,t.daughters.map(selectedLocalTimeArgument),{start,end},schedule);
     if(local)return local;
   }
 }
 // A separate Count, Clock or Duration does not replace this same
 // recipient's selected event. A procedure, other Action or headless dose
 // cannot borrow the event from a neighbouring medication.
 const activity=selectedScope==="administration" && m.administration?.owner===owner && m.selectedAction?.frame===owner
   ? m.selectedAction.activityTime : undefined;
 if(activity && activity!==t && !schedule.activityTiming)schedule={...schedule,activityTiming:activity.schedule.activityTiming};
 const selected="predicate" in owner?{owner}:{nominalOwner:owner};
 const courseOrigin=selectedScope==="administration"&&t.daughters?.find(d=>d.courseOrigin?.followsCourse&&owner.span&&d.sourceRange.end<=owner.span.start)?.courseOrigin;
 let outcomes:HpsgInstructionFeature[]|undefined;
 for(const d of t.daughters??[]){
   let note=d.nonCalendarOutcome;if(!note)continue;
   if(selectedScope==="administration"&&"predicate" in owner&&m.selectedAction?.frame===owner){
     const frame=preserveSelectedActionOrigin(owner,{...owner,args:[d.argument],span:d.sourceRange,sourceText:note.text});
     note={...note,frames:[frame]};
   }
   (outcomes??=[]).push(note);
 }
 let eventNouns:typeof schedule.eventNouns;
 const constraints=t.daughters?.map(d=>{
  // Publish the original noun of each actual selected event, not any chart
  // neighbour or a stale noun left by a later structured anchor replacement.
  if(d.value.eventNouns&&schedule.when)for(const n of d.value.eventNouns)
   if(schedule.when.indexOf(n.when)>=0)(eventNouns??=[]).push(n);
  return {...d,...selected,selectedScope};
 })??[{value:t.schedule,sourceRange:t.range,...selected,selectedScope}];
 if(eventNouns)schedule={...schedule,eventNouns};
 if(activity && activity!==t && !temporal?.constraints?.some(c=>c.owner===owner&&c.value===activity.schedule))
   for(const d of activity.daughters??[])constraints.push({...d,...selected,selectedScope});
 // Retain the exact two selected recurrence occurrences when the
 // code and independently stated repeat contradict one another.
 const conflictingRanges=selectedScope==="administration"&&conflictingDailyCadence(schedule.timingCode,schedule)
   ? constraints.filter(c=>c.value.timingCode).map(c=>c.sourceRange):undefined;
 const r=t.calendarRestriction,prior=m.synsem.cont.clinicalAdjunct;
 const adjunct=r?{...prior,...r,localRanges:[...prior?.localRanges??[],...r.localRanges],evidence:[...prior?.evidence??[],...r.evidence]}:prior;
 if(r&&selectedScope==="administration")schedule=selectCalendarRestriction(schedule,r,constraints)??schedule;
 return {...m,...(t.jointVisitCount!==undefined?{originalJointVisits:t.jointVisitCount}:{}),...(schedule.timingReference==="previous"?{referencedPosition:{implicitCivilVisits:t.implicitCivilVisits,serialOpportunities:t.serialOpportunities}}:{}),key:[...keyParts(m.key),...t.origins],sourceRange:{start,end},synsem:{...m.synsem,
  cont:{...m.synsem.cont,clinicalAdjunct:adjunct},head:{...head,schedule:selectedScope==="administration"?schedule:{...schedule,attachmentClass:"procedure"}},valence:{...valence,...(outcomes?.length?{instructions:[...valence.instructions??[],...outcomes]}:{}),
   temporal:{...temporal,...(courseOrigin?{durations:[...temporal?.durations??[],courseOrigin]}:{}),...(conflictingRanges?.length===2?{recurrenceRanges:conflictingRanges}:{}),constraints:[...(temporal?.constraints??[]),...constraints]}}}};
}
