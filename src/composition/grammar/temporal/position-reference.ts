import {boundedPort} from "../../bounded";
import type {TimeValue} from "./values";
export const definitePositionReference=boundedPort<{},TimeValue>("time.selected-definite-position-reference",{});
import {dailyClockPositions,namedDailyEventCount} from "../../../timing-summary";
import {EventTiming} from "../../../types";
import type {CompositionMember} from "../../domain";
import {refineCountForPositions} from "./intersection";
import {TimeSlot,timeSlots} from "./values";
/** The two operands are the selected, adjacent original administrations,
 * never an earlier reading searched out of the chart. A finite ordinary
 * phase may supply its actual positions but not its Amount, runtime, clinical guard,
 * count or extent. With no unique answer, retain the open position. */
export function resolvePreviousPosition(from:CompositionMember,to:CompositionMember,relation:"successor"|"alternative"="successor"):CompositionMember|undefined{
 const a=from.synsem,b=to.synsem,s=a.head.schedule,t=b.head.schedule;
 if(!s||!t||t.timingReference!=="previous"||!t.unresolvedClock||
    !from.administration||!to.administration||from.choice||to.choice||from.residual||to.residual||
    a.valence.prn||a.cont.clinicalAdjunct||a.cont.scopedAdministrations?.length||a.valence.instructionWithholding?.length||
    relation==="successor"&&s.duration===undefined&&!s.boundsEnd&&s.count===undefined||s.durationMax!==undefined||s.durationComparator||
    s.unresolvedClock||s.unresolvedCalendar||s.unresolvedPhaseStart||s.eventAlternatives?.length||s.activityTiming?.length||
    timeSlots(s)&~(TimeSlot.Clock|TimeSlot.Anchor|TimeSlot.Cadence|TimeSlot.Course|TimeSlot.End|TimeSlot.Count|TimeSlot.OccurrenceDuration)||
    s.frequencyMax!==undefined||s.periodMax!==undefined||s.period!==undefined&&(s.period!==1||s.periodUnit!=="d")||
    (!s.timeOfDay?.length&&!s.when?.length)||(s.when?.indexOf(EventTiming.Immediate)??-1)>=0)return;
 // A choice may refer to its other authored option without executing that
 // option. Its newly stated frequency must agree with the actual positions:
 // two clocks cannot fill "three times at the same times". An uncounted
 // patient-specific meal anchor is not evidence of a fixed cardinality.
 if(relation==="alternative"&&t.frequency!==undefined&&!to.referencedPosition?.implicitCivilVisits){
  const count=s.timeOfDay?.length?(s.when?.length?from.originalJointVisits:dailyClockPositions(s.timeOfDay)?.size):s.when?.length?namedDailyEventCount(s.when):undefined;
  if(t.period!==1||t.periodUnit!=="d"||t.frequencyMax!==undefined||t.periodMax!==undefined||count!==t.frequency)return;
 }
 const {unresolvedClock,timingReference,...schedule}=t;
 schedule.timeOfDay=s.timeOfDay;schedule.when=s.when;
 schedule.offset=s.offset;schedule.offsetMin=s.offsetMin;schedule.offsetMax=s.offsetMax;
 refineCountForPositions(schedule,to.referencedPosition?.implicitCivilVisits,to.referencedPosition?.serialOpportunities,from.originalJointVisits);
 const next={...to,referencedPosition:undefined,originalJointVisits:from.originalJointVisits,key:[from,to],synsem:{...b,head:{...b.head,schedule}}};
 return next;
}
