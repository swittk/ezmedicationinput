import {boundedPort,deriveBinary,deriveUnary,oneOf,literal,slot,fromRight,fromLeft} from "../../bounded";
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
export const clockDomainNoun=boundedPort<{geometry:Geometry;relativeDay:boolean},TimeValue>("clock.selected-domain",{geometry:geometryDomain,relativeDay:oneOf(false,true)});
export const refinedCivilClock=boundedPort<{sort:"clock";relativeDay:boolean},TimeValue>("clock.daypart-refinement",{sort:oneOf("clock"),relativeDay:oneOf(false,true)});
/** The original scalar clock refines the adjacent *compatible* daypart, not
 * two separately coordinated visits. An incompatible point, a meal whose
 * time may be configured, offset, OR group or date cannot pass the equation.
 * Enumerated restrictions come from the registered clinical daypart domains;
 * there is no local time policy or table of sentence combinations. */
export function daypartClockRules(point:Port<{kind:TimingAtom;geometry:Geometry},TimeValue>){
 const rules:RegisteredRule[]=[deriveUnary({id:"clock.ordinary-daypart-domain",input:point,out:clockDomainNoun,requires:[isOneOf(slot(point,"geometry"),...daypartDomains)],assign:{geometry:fromLeft("geometry"),relativeDay:literal(false)},selectedInputs:"left",realize:(_f,p)=>p.value})];
 for(const [event,range] of DOSE_TARGET_DAYPART_CLOCK_RANGES){
  const nominal=is(slot(clockDomainNoun,"geometry"),event),clock=isOneOf(slot(point,"geometry"),...civilHours.filter(h=>clockHourInRange(h,range)));
  const select=(d:TimeValue,c:TimeValue,domainFirst:boolean)=>{
    const a=domainFirst?d:c,b=domainFirst?c:d,first=a.lexicalSource!,last=b.lexicalSource!;
    const range={start:first.range.start,end:last.range.end},source={...first,last:last.last,range,text:first.input.slice(range.start,range.end)};
    // Preserve the domain's own civil restriction, but it supplies no second clock.
    return {...c,range,lexicalSource:source,schedule:{...d.schedule,...c.schedule,when:undefined,sourceRanges:[d.range,c.range]},origins:[...a.origins,...b.origins],
     daughters:[...(a.daughters??[]),...(b.daughters??[])]};
  };
  rules.push(deriveBinary({id:"clock.refine-daypart/"+event,left:clockDomainNoun,right:point,out:refinedCivilClock,
   leftRequires:[nominal],rightRequires:[clock],assign:{sort:literal("clock"),relativeDay:fromLeft("relativeDay")},selectedInputs:"both",realize:(_f,d,c)=>select(d.value,c.value,true)}),
   deriveBinary({id:"clock.refine-point/"+event,left:point,right:clockDomainNoun,out:refinedCivilClock,
   leftRequires:[clock],rightRequires:[nominal],assign:{sort:literal("clock"),relativeDay:fromRight("relativeDay")},selectedInputs:"both",realize:(_f,c,d)=>select(d.value,c.value,false)}));
 }return rules;
}
