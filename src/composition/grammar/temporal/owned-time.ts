import {type CompositionMember,keyParts} from "../../domain";
import type {AdviceFrame} from "../../../types";
import {TimeSlot,type TimeValue} from "./values";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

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
export function realizeOwnedTime(m:CompositionMember,t:TimeValue,owner:AdviceFrame,selectedScope:"administration"|"procedure",schedule=selectedSchedule(t)):CompositionMember {
 const {head,valence}=m.synsem,{temporal}=valence,start=Math.min(m.sourceRange.start,t.range.start),end=Math.max(m.sourceRange.end,t.range.end);
 const constraints=t.daughters?.map(d=>({...d,owner,selectedScope}))??[{value:t.schedule,sourceRange:t.range,owner,selectedScope}];
 return {...m,key:[...keyParts(m.key),...t.origins],sourceRange:{start,end},synsem:{...m.synsem,
  head:{...head,schedule:selectedScope==="administration"?schedule:{...schedule,attachmentClass:"procedure"}},valence:{...valence,
   temporal:{...temporal,constraints:[...(temporal?.constraints??[]),...constraints]}}}};
}
