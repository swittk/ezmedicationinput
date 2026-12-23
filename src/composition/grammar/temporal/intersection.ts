import {boundedPort,deriveUnary,disjointUnion,oneOf,slot,literal} from "../../bounded";
import {is,type Port} from "../../kernel";
import type {TimeValue} from "./values";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

export type TimingAtom="clock"|"event"|"weekday"|"periodic-calendar"|"calendar-member"|"cadence"|"anchored-cadence"|"course"|"count"|"limit"|"calendar-exception"|"date-event"|"date-start"|"date-end";
/** Absolute clock and relative daypart both occupy the basic visit-position
 * role. A second position requires a registered coordination or a compatible
 * refinement, never blind overwrite. A compound coded frequency can occupy
 * both cadence and position. Neither slot encodes an earlier clinical owner. */
const flag=oneOf(false,true);
interface Occupancy {readonly position:boolean;readonly calendar:boolean;readonly cadence:boolean;readonly course:boolean;readonly count:boolean;readonly limit:boolean;readonly start:boolean;readonly end:boolean;readonly exclusion:boolean}
export const standingTime=boundedPort<Occupancy,TimeValue>("time.standing-valences",{position:flag,calendar:flag,cadence:flag,course:flag,count:flag,limit:flag,start:flag,end:flag,exclusion:flag});
/** A completed schedule is opaque to its receiving Action: only its source
 * position and selected value matter. Original occupancy stays on the
 * registered Time operands that actually unify independent dimensions. */
export const postposedTime=boundedPort<{},TimeValue>("time.postposed-valences",{});
export const preposedTime=boundedPort<{},TimeValue>("time.preposed-valences",{});
const ordinaryPreposedTime=deriveUnary({id:"time.ordinary-preposed",input:standingTime,out:preposedTime,assign:{},selectedInputs:"left",realize:(_f,t)=>t.value});
export const ordinaryPostposedTime=deriveUnary({id:"time.ordinary-postposed",input:standingTime,out:postposedTime,
 assign:{},selectedInputs:"left",realize:(_f,t)=>t.value});
const atomRoles:Record<TimingAtom,readonly (keyof Occupancy)[]>={
 clock:["position"],event:["position"],weekday:["calendar"],"periodic-calendar":["calendar","cadence"],"calendar-member":["calendar"],cadence:["cadence"],"anchored-cadence":["position","cadence"],
 "calendar-exception":["exclusion"],"date-event":["calendar"],"date-start":["start"],"date-end":["end"],course:["course"],count:["count"],limit:["limit"]
};
export function selectedUnion(a:TimeValue,b:TimeValue):TimeValue{
 const schedule:HpsgScheduleFeature={...a.schedule};
 for(const key of Object.keys(b.schedule) as (keyof HpsgScheduleFeature)[])
  if(key!=="sourceRanges"&&b.schedule[key]!==undefined)Object.assign(schedule,{[key]:b.schedule[key]});
 schedule.sourceRanges=[...(a.schedule.sourceRanges??[a.range]),...(b.schedule.sourceRanges??[b.range])];
 return {calendarRestriction:a.calendarRestriction??b.calendarRestriction,calendarBasis:a.calendarBasis??b.calendarBasis,defaultCadence:a.defaultCadence??b.defaultCadence,range:{start:a.range.start,end:b.range.end},slots:a.slots|b.slots,schedule,origins:[...a.origins,...b.origins],
  daughters:[...a.daughters??[],...b.daughters??[]]};
}
export function temporalIntersection(raw:Port<{readonly kind:TimingAtom},TimeValue>){
 return [ordinaryPreposedTime,ordinaryPostposedTime,...(Object.keys(atomRoles) as TimingAtom[]).map(kind=>{const has=(role:keyof Occupancy)=>literal(atomRoles[kind].indexOf(role)>=0);return deriveUnary({
  id:"time.occupancy/"+kind,input:raw,out:standingTime,requires:[is(slot(raw,"kind"),kind)],
  assign:{position:has("position"),calendar:has("calendar"),cadence:has("cadence"),course:has("course"),count:has("count"),limit:has("limit"),start:has("start"),end:has("end"),exclusion:has("exclusion")},selectedInputs:"left",realize:(_f,t)=>t.value});}),
  disjointUnion({id:"time.independent-slot-union",port:standingTime,selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)})];
}
