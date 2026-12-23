import {physicalEnclosures} from "../coordination/enclosures";
import {punctuationPort} from "../program/terminal";
import {boundedPort,deriveUnary,deriveBinary,disjointUnion,oneOf,slot,literal,fromLeft} from "../../bounded";
import {is,type Port} from "../../kernel";
import type {TimeValue} from "./values";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

export type TimingAtom="immediate"|"clock"|"event"|"weekday"|"periodic-calendar"|"calendar-member"|"cadence"|"anchored-cadence"|"course"|"count"|"limit"|"calendar-exception"|"date-event"|"date-start"|"date-end";
/** Absolute clock and relative daypart both occupy the basic visit-position
 * role. A second position requires a registered coordination or a compatible
 * refinement, never blind overwrite. A compound coded frequency can occupy
 * both cadence and position. Neither slot encodes an earlier clinical owner. */
export const positionalSorts=["clock","event","weekday","date-event"] as const;
export const positionalDomain=oneOf(...positionalSorts);
const flag=oneOf(false,true);
export interface Occupancy {readonly immediate:boolean;readonly position:boolean;readonly calendar:boolean;readonly cadence:boolean;readonly course:boolean;readonly count:boolean;readonly limit:boolean;readonly start:boolean;readonly end:boolean;readonly exclusion:boolean}
export const roleLayout={immediate:flag,position:flag,calendar:flag,cadence:flag,course:flag,count:flag,limit:flag,start:flag,end:flag,exclusion:flag};
export const occupiedRoleNames=Object.keys(roleLayout) as (keyof Occupancy)[];
export const standingTime=boundedPort<Occupancy,TimeValue>("time.standing-valences",roleLayout);
export const positionalTime=boundedPort<Occupancy&{kind:TimingAtom},TimeValue>("time.original-positional-roles",{...roleLayout,kind:positionalDomain});
/** A completed schedule is opaque to its receiving Action: only its source
 * position and selected value matter. Original occupancy stays on the
 * registered Time operands that actually unify independent dimensions. */
export const postposedTime=boundedPort<{singularImmediate:boolean},TimeValue>("time.postposed-valences",{singularImmediate:flag});
export const preposedTime=boundedPort<{singularImmediate:boolean},TimeValue>("time.preposed-valences",{singularImmediate:flag});
/** Only an unqualified, uncoordinated original immediate position denotes a unique order-relative point. */
export const singularImmediate=fromLeft("immediate");
/** A comma may delimit a fronted modifier from its local owner. It does
 * not terminate a signed scope or license another positive administration. */
export const frontedTemporalRoles=boundedPort<Occupancy,TimeValue>("time.fronted-roles",roleLayout);
const originalFrontedRoles=deriveUnary({id:"time.original-fronted-roles",input:standingTime,out:frontedTemporalRoles,
 assign:roleEquations(fromLeft),selectedInputs:"left",realize:(_f,t)=>t.value});
const delimitedFrontedRoles=deriveBinary({id:"time.delimited-fronted-roles",left:standingTime,right:punctuationPort,out:frontedTemporalRoles,
 rightRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:roleEquations(fromLeft),selectedInputs:"left",realize:(_f,t)=>t.value});
const ordinaryPreposedTime=deriveUnary({id:"time.ordinary-preposed",input:frontedTemporalRoles,out:preposedTime,assign:{singularImmediate},selectedInputs:"left",realize:(_f,t)=>t.value});
export const ordinaryPostposedTime=deriveUnary({id:"time.ordinary-postposed",input:standingTime,out:postposedTime,
 assign:{singularImmediate},selectedInputs:"left",realize:(_f,t)=>t.value});
const atomRoles:Record<TimingAtom,readonly (keyof Occupancy)[]>={
 immediate:["position","immediate"],clock:["position"],event:["position"],weekday:["calendar"],"periodic-calendar":["calendar","cadence"],"calendar-member":["calendar"],cadence:["cadence"],"anchored-cadence":["position","cadence"],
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

export function roleEquations<T>(f:(key:keyof Occupancy)=>T):{[K in keyof Occupancy]:T}{
 const out={} as Record<keyof Occupancy,T>;for(const k of occupiedRoleNames)out[k]=f(k);return out;
}
export const independentTimeSlots=disjointUnion({id:"time.independent-slot-union",port:standingTime,originalOnly:["immediate"],boxes:physicalEnclosures,selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)});
function rolesOf(kind:TimingAtom){const has=(role:keyof Occupancy)=>literal(atomRoles[kind].indexOf(role)>=0);
 return roleEquations(has);}
export function occupiedTimeAtoms(raw:Port<{readonly kind:TimingAtom},TimeValue>,kinds:readonly TimingAtom[],prefix="time.occupancy/"){return kinds.map(kind=>deriveUnary({
  id:prefix+kind,input:raw,out:standingTime,requires:[is(slot(raw,"kind"),kind)],assign:rolesOf(kind),selectedInputs:"left",realize:(_f,t)=>t.value}));}
export function temporalIntersection(raw:Port<{readonly kind:TimingAtom},TimeValue>){
 return [originalFrontedRoles,delimitedFrontedRoles,ordinaryPreposedTime,ordinaryPostposedTime,...occupiedTimeAtoms(raw,Object.keys(atomRoles) as TimingAtom[]),...([...positionalSorts,"immediate"] as const).map(kind=>deriveUnary({
  id:"time.positional-valence/"+kind,input:raw,out:positionalTime,requires:[is(slot(raw,"kind"),kind)],
  assign:{...rolesOf(kind==="immediate"?"event":kind),kind:literal(kind==="immediate"?"event":kind)},selectedInputs:"left",realize:(_f,t)=>t.value})),independentTimeSlots];
}
