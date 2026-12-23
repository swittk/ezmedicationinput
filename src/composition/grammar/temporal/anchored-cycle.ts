import {selectedCycleSource} from "../../../canonical/modifier-source";
import {FhirPeriodUnit,type TextRange,type CanonicalCycleDayConstraint} from "../../../types";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

function unitDays(q:number|undefined,u:string|undefined){return q===undefined?undefined:u===FhirPeriodUnit.Day?q:u===FhirPeriodUnit.Week?q*7:undefined;}
/** An absolute start bounds the original course segment, not a fresh
 * segment-local calendar date on each iteration. An existing fixed-period
 * recurrence can faithfully carry an anchored singleton day (including
 * distinct actual clocks) in constant space. Never expand cycle × offsets. */
export function selectedAnchoredCycle(local:HpsgScheduleFeature,cycle:HpsgScheduleFeature,range:TextRange,sourceText:string):HpsgScheduleFeature{
 // A once-only course has no later window whose origin could be lost.
 if(cycle.repeatCount===1)return {...local,...cycle,sourceRanges:[...local.sourceRanges??[],range]};
 const interval=cycle.repeatCycle!,period=unitDays(interval.value,interval.code??interval.unit),span=unitDays(cycle.duration,cycle.durationUnit);
 const times=local.timeOfDay??[],when=local.when??[],visits=times.length||when.length||1;
 const explicitCadence=local.period!==undefined||local.periodUnit!==undefined||local.frequency!==undefined;
 const daily=(!explicitCadence||(local.period===1&&local.periodUnit==="d"&&(local.frequency??1)===visits));
 if(span!==1||period===undefined||period<1||!Number.isSafeInteger(period)||!daily||
    !!(when.length>1||when.length&&times.length)||local.count!==undefined||local.countMax!==undefined||
    local.periodMax!==undefined||local.frequencyMax!==undefined||local.dayOfWeek?.length||local.dayOfMonth?.length||
    local.calendarEvents?.length||local.boundsEnd||local.timingReference||local.unresolvedCalendar||
    local.clockWindow||local.eventWindow||local.offset!==undefined||local.activityTiming?.length){
   const constraint:CanonicalCycleDayConstraint={days:[],periodDays:period,cycles:cycle.repeatCount,anchor:local.boundsStart,
     reason:"unsupported-anchored-cycle-window",sourceText};
   constraint.sourceBaseline=selectedCycleSource(constraint);
   return {...local,cycleDayConstraint:constraint,sourceRanges:[...local.sourceRanges??[],range]};
 }
 return {...local,period,periodUnit:FhirPeriodUnit.Day,frequency:visits,timingCode:undefined,
  count:cycle.repeatCount===undefined?undefined:cycle.repeatCount*visits,sourceRanges:[...local.sourceRanges??[],range]};
}
