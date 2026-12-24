import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,nextDueDoses} from "../../src";
const from="2027-01-04T00:00:00Z",opt={orderedAt:from,from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:4};
function views(s:string,f:(v:any)=>void) {
 const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
 for(const v of wires(parseSig(s))){f(v);for(const locale of ["en","th"] as const){
  const text=formatSig(v,"long",{locale,realizationMode:"normalized"}),p=parseSig(text,{locale});
  expect(p.meta.leftoverText,text).toBeFalsy();for(const x of wires(p))f(x);
 }}
}
it.each([
 ["Take one capsule PO at 6 PM daily",["18:00"],1,"cap"],
 ["Take 2 tabs PO at 06:30 daily",["06:30"],2,"tab"],
 ["Take 1 tablet daily at 08:00 and 20:00",["08:00","20:00"],1,"tab"]
] as const)("the authored civil period repeats the actual distinct fixed positions: %s",(source,clocks,amount,unit)=>{
 views(source,v=>{const m=importCanonicalCourse(v).stages.flatMap(s=>s.administrations)[0];
  expect(m.amounts[0].quantity).toMatchObject({value:amount,unit});expect(m.schedule?.recurrence).toMatchObject({period:1,periodUnit:"d",frequency:clocks.length});
  expect(nextDueDoses(v,opt).map(s=>s.slice(11,16))).toEqual([0,1,2,3].map(i=>clocks[i%clocks.length]));
  expect(calculateTotalUnits({...opt,dosage:v}).totalUnits).toBe(amount*clocks.length*7);
 });
});
it("two original fixed clocks cannot repeal an explicit once-daily count",()=>{
 views("Take 1 tablet once daily at 08:00 and 20:00",v=>{expect(()=>calculateTotalUnits({...opt,dosage:v})).toThrow();});
});

it.each([
 ["Take 2 tablets every morning at 08:17 every week",["08:17"],2],
 ["Take 2 tablets at 09:13 in the morning weekly",["09:13"],2],
 ["Take 1 tablet weekly in the morning at 9 am",["09:00"],1],
 ["Take 1 tablet morning at 08:17 and evening at 20:37",["08:17","20:37"],14],
 ["รับประทาน 1 เม็ด ทุกเช้า เวลา 09:00 นาน 3 วัน",["09:00"],3],
 ["Take 1 tablet every other morning at 08:00",["08:00"],4],
 ["Take 1 tablet nightly at 02:05",["02:05"],7],
] as const)("one stated hour refines the actual compatible daypart, not its configurable clinic clock: %s",(s,hours,total)=>views(s,v=>{
 const q={...opt,eventClock:{MORN:"06:21",EVE:"18:44",NIGHT:"23:19"}};const due=nextDueDoses(v,q);
 expect(due.length).toBeGreaterThan(0);expect(due.map(d=>d.slice(11,16))).toEqual(due.map((_,i)=>hours[i%hours.length]));
 expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(total);
}));
it.each(["Take 1 tablet every morning at 22:00 weekly","Take 1 tablet every afternoon at 02:05"])("a contradicting point does not turn its broad position into another due dose: %s",s=>{
 for(const v of [parseSig(s).fhir,parseSig(s).fhirNext]){expect(nextDueDoses(v,opt)).toEqual([]);expect(()=>calculateTotalUnits({...opt,dosage:v})).toThrow();}
});
