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
