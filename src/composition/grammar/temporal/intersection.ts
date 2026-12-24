import {dailyClockCountConflict,dailyClockPositions,dailyEventCountConflict,namedDailyEventCount} from "../../../timing-summary";
import {timingCodeForDailyFrequency} from "../../../timing-period";
import {physicalEnclosures} from "../coordination/enclosures";
import {punctuationPort} from "../program/terminal";
import {boundedPort,finiteMeet,fromRight,deriveUnary,deriveBinary,disjointUnion,oneOf,slot,literal,fromLeft} from "../../bounded";
import {is,type Port} from "../../kernel";
import type {TimeValue} from "./values";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

export type TimingAtom="order-point"|"immediate"|"clock"|"event"|"displaced-event"|"unindexed-event"|"weekday"|"periodic-calendar"|"calendar-member"|"cadence"|"anchored-cadence"|"course"|"count"|"limit"|"calendar-exception"|"date-event"|"date-start"|"date-end";
/** Absolute clock and relative daypart both occupy the basic visit-position
 * role. A second position requires a registered coordination or a compatible
 * refinement, never blind overwrite. A compound coded frequency can occupy
 * both cadence and position. Neither slot encodes an earlier clinical owner. */
export const positionalSorts=["clock","event","weekday","date-event"] as const;
export const positionalDomain=oneOf(...positionalSorts);
export type PositionCohort="visit-position"|"weekday"|"date-event"|"dated-visit";
export const ordinaryCohort=oneOf("visit-position","weekday","date-event");
import {occupiedRoleNames,roleLayout,roleEquations,type Occupancy} from "./role-layout";
export {occupiedRoleNames,roleLayout,roleEquations,type Occupancy} from "./role-layout";
const flag=oneOf(false,true);
export const daySelection=oneOf("unavailable","eligible","governed");
export type DaySelection="unavailable"|"eligible"|"governed";
export const standingTime=boundedPort<Occupancy,TimeValue>("time.standing-valences",roleLayout);
export const positionalTime=boundedPort<Occupancy&{kind:TimingAtom;cohort:PositionCohort;daySelection:DaySelection;distribute:boolean},TimeValue>("time.original-positional-roles",{...roleLayout,kind:positionalDomain,cohort:ordinaryCohort,daySelection,distribute:flag});
/** A completely sealed presentation needs no role mask. An open Action
 * retains one original role witness for a potential later complement. */
export const postposedTime=boundedPort<{singularImmediate:boolean},TimeValue>("time.postposed-valences",{singularImmediate:flag});
export const openPostposedTime=boundedPort<Occupancy&{singularImmediate:boolean;sourceClosed:boolean},TimeValue>("time.postposed-role-witness",{...roleLayout,singularImmediate:flag,sourceClosed:flag});
export const preposedTime=boundedPort<Occupancy&{singularImmediate:boolean},TimeValue>("time.preposed-valences",{...roleLayout,singularImmediate:flag});
/** Only an unqualified, uncoordinated original immediate position denotes a unique order-relative point. */
export const singularImmediate=fromLeft("immediate");
/** A comma may delimit a fronted modifier from its local owner. It does
 * not terminate a signed scope or license another positive administration. */
export const frontedTemporalRoles=boundedPort<Occupancy,TimeValue>("time.fronted-roles",roleLayout);
const originalFrontedRoles=deriveUnary({id:"time.original-fronted-roles",input:standingTime,out:frontedTemporalRoles,
 assign:roleEquations(fromLeft),selectedInputs:"left",realize:(_f,t)=>t.value});
// A closing comma belongs only to the actual preceding local Time. It is
// not an independent Time atom and cannot widen the atomic role union.
const commaClosedRoles=boundedPort<Occupancy,TimeValue>("time.comma-closed-roles",roleLayout);
const delimitedFrontedRoles=deriveBinary({id:"time.delimited-fronted-roles",left:standingTime,right:punctuationPort,out:commaClosedRoles,
 rightRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:roleEquations(fromLeft),selectedInputs:"left",realize:(_f,t)=>t.value});
const closedFrontedTime=deriveUnary({id:"time.delimited-fronted-owner",input:commaClosedRoles,out:frontedTemporalRoles,
 assign:roleEquations(fromLeft),selectedInputs:"left",realize:(_f,t)=>t.value});
const ordinaryPreposedTime=deriveUnary({id:"time.ordinary-preposed",input:frontedTemporalRoles,out:preposedTime,assign:{...roleEquations(fromLeft),singularImmediate},selectedInputs:"left",realize:(_f,t)=>t.value});
export const ordinaryPostposedTime=deriveUnary({id:"time.ordinary-postposed",input:standingTime,out:openPostposedTime,
 assign:{...roleEquations(fromLeft),sourceClosed:literal(false),singularImmediate},selectedInputs:"left",realize:(_f,t)=>t.value});
const atomRoles:Record<TimingAtom,readonly (keyof Occupancy)[]>={
 "order-point":["position","start"],immediate:["position","immediate"],clock:["position"],event:["position"],"unindexed-event":["position"],"displaced-event":["position"],weekday:["calendar"],"periodic-calendar":["calendar","cadence"],"calendar-member":["calendar"],cadence:["cadence"],"anchored-cadence":["position","cadence"],
 "calendar-exception":["exclusion"],"date-event":["calendar"],"date-start":["start"],"date-end":["end"],course:["course"],count:["count"],limit:["limit"]
};
/** A definite position may be filled at the original Time join or later by
 * its selected antecedent. Both use the same counted-vs-civil rule. */
export function refineCountForPositions(schedule:HpsgScheduleFeature,implicitCivilVisits?:boolean,serialOpportunities?:boolean,jointVisitCount?:number){
 if(implicitCivilVisits && (schedule.when?.length || schedule.timeOfDay?.length)){
   // A civil day repeats the actual selected positions. Its implicit
   // one-visit abbreviation is valid for one fixed position only. A clock
   // and an Event may identify the same visit; a generic meal is not a
   // fixed count. Never synthesize a coded BID from a pair of clock points.
   const clocks=schedule.timeOfDay,events=schedule.when;
   // A repeated multi-day stride selects which civil days occur. Its
   // positions repeat *on each selected day*. They do not state a count
   // to distribute across all days of the period.
   const n=schedule.periodUnit!=="d"&&serialOpportunities?undefined:schedule.periodUnit==="d"&&schedule.period!==1?undefined:clocks?.length ? (events?.length?jointVisitCount:dailyClockPositions(clocks)?.size)
     : events?.length ? namedDailyEventCount(events) : undefined;
   if(n!==1)delete schedule.timingCode;
   if(n===undefined)delete schedule.frequency;else schedule.frequency=n;
 }else if(schedule.frequency!==undefined&&!schedule.timingCode&&(schedule.when?.length||schedule.timeOfDay?.length)){
   // The count was authored, not supplied by a period by default. Preserve
   // the canonical contradiction only when those exact named visits exceed it;
   // normal numeric cadences keep the clinic's numeric (not coded) defaults.
   const code=timingCodeForDailyFrequency(schedule.frequency);
   if(dailyEventCountConflict(schedule,code,schedule.when,schedule.timeOfDay)||dailyClockCountConflict(schedule,code,schedule.timeOfDay,schedule.when,schedule.dayOfMonth))
     schedule.timingCode=code;
 }
}
export function selectedUnion(a:TimeValue,b:TimeValue):TimeValue{
 const schedule:HpsgScheduleFeature={...a.schedule};
 for(const key of Object.keys(b.schedule) as (keyof HpsgScheduleFeature)[])
  if(key!=="sourceRanges"&&b.schedule[key]!==undefined)Object.assign(schedule,{[key]:b.schedule[key]});
 schedule.sourceRanges=[...(a.schedule.sourceRanges??[a.range]),...(b.schedule.sourceRanges??[b.range])];
 const implicitCivilVisits=a.implicitCivilVisits??b.implicitCivilVisits,serialOpportunities=a.serialOpportunities??b.serialOpportunities;
 const jointVisitCount=a.jointVisitCount??b.jointVisitCount;
 refineCountForPositions(schedule,implicitCivilVisits,serialOpportunities,jointVisitCount);
 const l=a.calendarRestriction,r=b.calendarRestriction;
 const restriction=l&&r?{...l,...r,localRanges:[...l.localRanges,...r.localRanges],evidence:[...l.evidence,...r.evidence]}:l??r;
 return {implicitCivilVisits,jointVisitCount,serialOpportunities,calendarRestriction:restriction,calendarBasis:a.calendarBasis??b.calendarBasis,defaultCadence:a.defaultCadence??b.defaultCadence,range:{start:a.range.start,end:b.range.end},slots:a.slots|b.slots,schedule,origins:[...a.origins,...b.origins],
  daughters:[...a.daughters??[],...b.daughters??[]]};
}

const finishPostposed=deriveUnary({id:"time.completed-postposed",input:openPostposedTime,out:postposedTime,assign:{singularImmediate:fromLeft("singularImmediate")},selectedInputs:"left",realize:(_f,t)=>t.value});
export const independentTimeSlots=disjointUnion({id:"time.independent-slot-union",port:standingTime,originalOnly:["immediate"],boxes:physicalEnclosures,selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)});
// A trailing separator does not itself make a postposed schedule. Only an
// independently proved, compatible right Time may discharge that delimiter.
// Otherwise it remains available to an actual following conditional clause.
function delimitedPostposedOperands(raw:Port<{readonly kind:TimingAtom},TimeValue>){
 const kinds=Object.keys(atomRoles) as TimingAtom[];
 const marked=boundedPort<{kind:TimingAtom},TimeValue>("time.preceded-by-comma",{kind:oneOf(...kinds)});
 const right=boundedPort<Occupancy,TimeValue>("time.delimited-original-roles",roleLayout);
 return [deriveBinary({id:"time.delimit-following-operand",left:punctuationPort,right:raw,out:marked,
  leftRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:{kind:fromRight("kind")},selectedInputs:"right",realize:(_f,_p,t)=>t.value}),
  ...occupiedTimeAtoms(marked,kinds,"time.delimited-occupancy/",right),
  deriveBinary({id:"time.delimited-postposed-owner",left:standingTime,right,out:openPostposedTime,compatibleOperandsOf:independentTimeSlots,
   assign:{...roleEquations(k=>k==="immediate"?literal(false):finiteMeet(k,k,true,false)),sourceClosed:literal(true),singularImmediate:literal(false)},
   selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)})];
}
function rolesOf(kind:TimingAtom){const has=(role:keyof Occupancy)=>literal(atomRoles[kind].indexOf(role)>=0);
 return roleEquations(has);}
export function occupiedTimeAtoms(raw:Port<{readonly kind:TimingAtom},TimeValue>,kinds:readonly TimingAtom[],prefix="time.occupancy/",out=standingTime){return kinds.map(kind=>deriveUnary({
  id:prefix+kind,input:raw,out,requires:[is(slot(raw,"kind"),kind)],assign:rolesOf(kind),selectedInputs:"left",realize:(_f,t)=>t.value}));}
export function temporalIntersection(raw:Port<{readonly kind:TimingAtom},TimeValue>){
 return [originalFrontedRoles,delimitedFrontedRoles,closedFrontedTime,...delimitedPostposedOperands(raw),ordinaryPreposedTime,ordinaryPostposedTime,finishPostposed,...occupiedTimeAtoms(raw,Object.keys(atomRoles) as TimingAtom[]),...([...positionalSorts,"immediate","unindexed-event","displaced-event"] as const).map(kind=>deriveUnary({
  id:"time.positional-valence/"+kind,input:raw,out:positionalTime,requires:[is(slot(raw,"kind"),kind)],
  assign:{...rolesOf(kind==="immediate"?"event":kind),distribute:literal(kind==="displaced-event"),cohort:literal(kind==="weekday"||kind==="date-event"?kind:"visit-position"),daySelection:literal(kind==="event"?"eligible":"unavailable"),kind:literal(kind==="immediate"||kind==="unindexed-event"||kind==="displaced-event"?"event":kind)},selectedInputs:"left",realize:(_f,t)=>t.value})),independentTimeSlots];
}
