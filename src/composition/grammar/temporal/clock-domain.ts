import {boundedPort,deriveBinary,oneOf,literal,slot} from "../../bounded";
import {is,isOneOf,type Port,type RegisteredRule} from "../../kernel";
import {DOSE_TARGET_DAYPART_CLOCK_RANGES,clockHourInRange} from "../../../timing-period";
import type {EventTiming} from "../../../types";
import type {TimingAtom} from "./intersection";
import type {TimeValue} from "./values";
export const civilHours=Array.from({length:24},(_,i)=>i);
export const daypartDomains=[...DOSE_TARGET_DAYPART_CLOCK_RANGES.keys()];
export type Geometry=number|EventTiming|null;
export const geometryDomain=oneOf(null,...civilHours,...daypartDomains);
export const daypartDomain=oneOf(null,...daypartDomains);
export const refinedCivilClock=boundedPort<{sort:"clock"},TimeValue>("clock.daypart-refinement",{sort:oneOf("clock")});
/** The original scalar clock refines the adjacent *compatible* daypart, not
 * two separately coordinated visits. An incompatible point, a meal whose
 * time may be configured, offset, OR group or date cannot pass the equation.
 * Enumerated restrictions come from the registered clinical daypart domains;
 * there is no local time policy or table of sentence combinations. */
export function daypartClockRules(point:Port<{kind:TimingAtom;geometry:Geometry},TimeValue>){
 const rules:RegisteredRule[]=[];
 for(const [event,range] of DOSE_TARGET_DAYPART_CLOCK_RANGES){
  const nominal=is(slot(point,"geometry"),event),clock=isOneOf(slot(point,"geometry"),...civilHours.filter(h=>clockHourInRange(h,range)));
  for(const domainFirst of [true,false])rules.push(deriveBinary({id:"clock.refine-"+(domainFirst?"daypart/":"point/")+event,left:point,right:point,out:refinedCivilClock,
   leftRequires:[domainFirst?nominal:clock],rightRequires:[domainFirst?clock:nominal],assign:{sort:literal("clock")},selectedInputs:"both",
   realize:(_f,a,b)=>{
    const d=domainFirst?a.value:b.value,c=domainFirst?b.value:a.value,first=a.value.lexicalSource!,last=b.value.lexicalSource!;
    const range={start:first.range.start,end:last.range.end},source={...first,last:last.last,range,text:first.input.slice(range.start,range.end)};
    // The named position is descriptive; publishing it as another executable
    // anchor alongside the stated clock could schedule the clinic default.
    return {...c,range,lexicalSource:source,schedule:{...c.schedule,sourceRanges:[d.range,c.range]},origins:[...a.value.origins,...b.value.origins],
     daughters:[...(a.value.daughters??[]),...(b.value.daughters??[])]};
   }}));
 }return rules;
}
