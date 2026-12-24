import {describe,expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDoses,calculateTotalUnits,FhirPeriodUnit} from "../../src";
const start="2027-01-04T00:00:00Z";
const q={orderedAt:start,from:start,timeZone:"UTC",durationValue:7,durationUnit:FhirPeriodUnit.Day};
function orders(s:string){
 const views=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,structuredClone(p.fhir),structuredClone(p.fhirNext),structuredClone(toFhirR5Dosages(p.fhirNext))];
 const raw=views(parseSig(s)),texts=new Set(raw.flatMap(w=>(["en","th"] as const).map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))));
 return [...raw,...[...texts].flatMap(text=>views(parseSig(text)))];
}
describe("original visit within a weekday clock window",()=>{
 it.each([["from 8 pm to 10 pm","20:00:00","22:00:00"],["from 22:00 to 02:00","22:00:00","02:00:00"]])("retains the two bounds and weekday without generating a midnight visit: %s",(window,from,to)=>{
  for(const w of orders("Take 1 tablet "+window+" on Friday.")){
   const [m]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   expect(m.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});
   expect(m.provisionalSchedule?.recurrence).toMatchObject({clockWindow:{start:from,end:to},dayOfWeek:["fri"]});
   expect(m.schedule).toBeUndefined();
   expect(nextDueDoses(w,{...q,limit:2})).toEqual([]);
   expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
  }
 });
 it("does not make the independently timed noon prescription provisional",()=>{
  for(const w of orders("Take 1 tablet from 8 pm to 10 pm on Friday. Take 2 tablets at noon.")){
   const [first,second]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   expect(first.provisionalSchedule?.recurrence?.dayOfWeek).toEqual(["fri"]);
   expect(second.amounts?.[0].quantity?.value).toBe(2);
   expect(second.schedule?.recurrence?.anchors).toEqual(["NOON"]);
   const dates=nextDueDoses(w,{...q,limit:7});
   expect(dates).toHaveLength(7);
   expect(dates.every(x=>x.includes("T12:00:00"))).toBe(true);
  }
 });
 it.each([["Take 1 tablet from 8 pm to 10 pm every Friday.",["20:00"],1],
   ["Take 1 tablet every six hours from 08:00 to 20:00 on Friday.",["08:00","14:00","20:00"],3]] as const)("uses actual cadence to place visits: %s",(s,clocks,units)=>{
    for(const w of orders(s)){
     expect(nextDueDoses(w,{...q,limit:clocks.length}).map(t=>t.slice(0,16))).toEqual(clocks.map(clock=>"2027-01-08T"+clock));
     expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(units);
    }
 });
});
