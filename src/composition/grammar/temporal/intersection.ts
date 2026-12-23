import {boundedPort,deriveUnary,disjointUnion,oneOf,slot,literal} from "../../bounded";
import {is,type Port} from "../../kernel";
import type {TimeValue} from "./values";
import type {HpsgScheduleFeature} from "../../../hpsg/signature";

export type TimingAtom="clock"|"event"|"weekday"|"cadence"|"anchored-cadence";
/** Absolute clock and relative daypart both occupy the basic visit-position
 * role. A second position requires a registered coordination or a compatible
 * refinement, never blind overwrite. A compound coded frequency can occupy
 * both cadence and position. Neither slot encodes an earlier clinical owner. */
const flag=oneOf(false,true);
interface Occupancy {readonly position:boolean;readonly calendar:boolean;readonly cadence:boolean}
export const standingTime=boundedPort<Occupancy,TimeValue>("time.standing-valences",{position:flag,calendar:flag,cadence:flag});
const atomRoles:Record<TimingAtom,Occupancy>={
 clock:{position:true,calendar:false,cadence:false},event:{position:true,calendar:false,cadence:false},
 weekday:{position:false,calendar:true,cadence:false},cadence:{position:false,calendar:false,cadence:true},
 "anchored-cadence":{position:true,calendar:false,cadence:true}
};
function selectedUnion(a:TimeValue,b:TimeValue):TimeValue{
 const schedule:HpsgScheduleFeature={...a.schedule};
 for(const key of Object.keys(b.schedule) as (keyof HpsgScheduleFeature)[])
  if(key!=="sourceRanges"&&b.schedule[key]!==undefined)Object.assign(schedule,{[key]:b.schedule[key]});
 schedule.sourceRanges=[...(a.schedule.sourceRanges??[a.range]),...(b.schedule.sourceRanges??[b.range])];
 return {range:{start:a.range.start,end:b.range.end},slots:a.slots|b.slots,schedule,origins:[...a.origins,...b.origins],
  daughters:[...a.daughters??[],...b.daughters??[]]};
}
export function temporalIntersection(raw:Port<{readonly kind:TimingAtom},TimeValue>){
 return [...(Object.keys(atomRoles) as TimingAtom[]).map(kind=>{const r=atomRoles[kind];return deriveUnary({
  id:"time.occupancy/"+kind,input:raw,out:standingTime,requires:[is(slot(raw,"kind"),kind)],
  assign:{position:literal(r.position),calendar:literal(r.calendar),cadence:literal(r.cadence)},selectedInputs:"left",realize:(_f,t)=>t.value});}),
  disjointUnion({id:"time.independent-slot-union",port:standingTime,selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)})];
}
