import {boundedPort,deriveUnary,deriveBinary,literal,slot} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {medicationNominal} from "../action/nominal-theme";
import {actionSlots,completedOrdinaryAmount} from "../action/certified-ports";
import {publishActionMember} from "../action/member";
import {positiveMeasuredTerm,selectedMember} from "../program/completion";
import type {Source} from "../action/terms";
import {clinicalSourceRegion} from "../program/source-region";
import {exceptionOperator} from "./exception";
import {positionalTime,occupiedRoleNames,refineCountForPositions} from "./intersection";
import {TimeSlot,timeSlots,type TimeValue} from "./values";

const doseGovernor=boundedPort<{},Source>("time.except-selected-dose",{});
export const excludedVisitPositions=boundedPort<{},TimeValue>("time.dose-position-selector",{});
const restriction=boundedPort<{},TimeValue>("time.closed-dose-exception",{});
/** Difference of authored positive visit identities, not instants inferred
 * from clinic settings. An event is not silently turned into a fixed clock.
 * No remaining position, a nonmatching selector or an independent count
 * cannot license a replacement midnight visit. */
function subtract(source:TimeValue,excluded:TimeValue):TimeValue|undefined{
 const s=source.schedule,x=excluded.schedule,c=new Set(x.timeOfDay),e=new Set(x.when);
 const a=s.timeOfDay??[],b=s.when??[],clocks=a.filter(v=>!c.has(v)),events=b.filter(v=>!e.has(v));
 const range={start:source.range.start,end:excluded.range.end},sourceRanges=[...s.sourceRanges??[source.range],excluded.range],origins=[...source.origins,...excluded.origins];
 const originalClocks=new Set(a),originalEvents=new Set(b);
 const matches=c.size+e.size>0&&[...c].every(v=>originalClocks.has(v))&&[...e].every(v=>originalEvents.has(v));
 const pointOnly=(t:TimeValue)=>!(timeSlots(t.schedule)&~(TimeSlot.Clock|TimeSlot.Anchor))&&t.schedule.offset===undefined&&t.schedule.offsetMin===undefined&&t.schedule.offsetMax===undefined;
 const independent=s.frequency!==undefined&&!source.implicitCivilVisits||s.frequencyMax!==undefined||s.timingCode&&!source.implicitCivilVisits;
 if(!matches||!pointOnly(excluded)||independent||s.unresolvedClock||s.timingReference||s.activityTiming?.length||s.eventAlternatives?.length||
    e.size&&(s.offset!==undefined||s.offsetMin!==undefined||s.offsetMax!==undefined)||(!clocks.length&&!events.length))return;
 const schedule={...s,timeOfDay:clocks.length?clocks:undefined,when:events.length?events:undefined,sourceRanges};
 const jointVisitCount=clocks.length+events.length;
 refineCountForPositions(schedule,source.implicitCivilVisits,source.serialOpportunities,jointVisitCount);
 const daughters=source.daughters?.filter(d=>{
  const r=d.value;return !(r.timeOfDay?.length&&r.timeOfDay.every(v=>c.has(v))||r.when?.length&&r.when.every(v=>e.has(v)));
 });
 return {...source,range,origins,schedule,daughters,jointVisitCount,slots:(source.slots&~(TimeSlot.Clock|TimeSlot.Anchor))|(clocks.length?TimeSlot.Clock:0)|(events.length?TimeSlot.Anchor:0)};
}
export const visitExceptionRules=[
 deriveBinary({id:"time.except-original-dose",left:exceptionOperator,right:medicationNominal,out:doseGovernor,rightRequires:[is(slot(medicationNominal,"concept"),"medication-dose")],
  assign:{},selectedInputs:"left",realize:(_f,h)=>h.value}),
 deriveUnary({id:"time.addressable-single-visit",input:positionalTime,out:excludedVisitPositions,
  requires:[isOneOf(slot(positionalTime,"kind"),"clock","event"),is(slot(positionalTime,"distribute"),false),...occupiedRoleNames.filter(k=>k!=="position").map(k=>is(slot(positionalTime,k),false))],
  assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}),
 deriveBinary({id:"time.except-dose-at-selected-visits",left:doseGovernor,right:excludedVisitPositions,out:restriction,fromRegion:clinicalSourceRegion.suffix,
  assign:{},selectedInputs:"both",realize:(_f,h,t)=>({...t.value,range:{start:h.value.range.start,end:t.value.range.end},origins:[h.value.first,...t.value.origins]})}),
 // An addressed dose selector qualifies a completed single prescription. It
 // is not an open Time on an arbitrary care action, nor an unqualified
 // antecedent for a missing quantity on a distant prescription.
 deriveBinary({id:"time.exclude-visits-from-prescription",left:actionSlots,right:restriction,out:positiveMeasuredTerm,fromRegion:clinicalSourceRegion.suffix,
  leftRequires:[...completedOrdinaryAmount,is(slot(actionSlots,"selectedTime"),true),is(slot(actionSlots,"position"),true),is(slot(actionSlots,"exclusion"),false)],
  assign:{qualified:literal(true),plural:literal(false),singularImmediate:literal(false)},selectedInputs:"both",realize:(_f,a,t)=>{
   const s=a.value.standingTime,standingTime=s&&subtract(s,t.value);
   const m=publishActionMember(standingTime?{...a.value,standingTime}:a.value);
   const value=standingTime?m:{...m,residual:{review:"adjacent" as const,range:t.value.range,tokens:{start:t.start,end:t.end},delimiterStart:t.start}};
   return selectedMember({start:a.start,end:t.end,value});
  }})
];
