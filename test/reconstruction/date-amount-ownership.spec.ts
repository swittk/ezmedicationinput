import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses,registerMedicationLexerLocalePack} from "../../src";
const q={from:"2026-10-01T00:00:00Z",orderedAt:"2026-10-01T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:22};
const opts={datePolicy:{referenceDate:"2026-10-01"}};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
function roundtrip(source:string,amounts:readonly number[],total:number,visits:number,point:string,locale:string){
 function verify(w:ReturnType<typeof wires>[number]){
  expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(a=>(a.amounts??[]).map(x=>x.quantity.value))).toEqual(amounts);
  const due=nextDueDoses(w,q).filter(d=>Date.parse(d)<Date.parse("2026-10-08T00:00:00Z")); expect(due).toHaveLength(visits);expect(due).toContain(point+"+00:00");
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
 }
 for(const w of wires(parseSig(source,{...opts,locale}))){
  verify(w);for(const l of ["en","th"])for(const cold of wires(parseSig(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),{...opts,locale:l})))verify(cold);
 }
}
it.each([
 ["Take 1 tablet on Oct 5, 2026 at 08:00",[1],1,1,"2026-10-05T08:00:00"],
 ["Take 0.5 tablet on October 5, 2026 at 08:00",[0.5],0.5,1,"2026-10-05T08:00:00"],
 ["Take 1 tablet on Oct 5, 2026 at 08:00 and 2 at 20:00",[1,2],15,8,"2026-10-05T08:00:00"],
 ["Take 1 tablet on Oct 5, 2026 at 08:00. Take 2 tablets at noon.",[1,2],15,8,"2026-10-05T08:00:00"],
 ["Take 1 tablet on Oct 5, 2 tablets at 20:00",[1,2],15,8,"2026-10-05T00:00:00"],
 ["Take 1 tablet on 2026-10-05 at 08:00",[1],1,1,"2026-10-05T08:00:00"],
 ["รับประทาน 1 เม็ด วันที่ 5 ตุลาคม 2569 เวลา 08:00",[1],1,1,"2026-10-05T08:00:00"],
 ["Take 1 tablet on day 2 at 08:00",[1],1,1,"2026-10-02T08:00:00"],
 ["Take 1 tablet at 8 am and 12 pm and 2 at 8 pm",[1,2],28,21,"2026-10-01T12:00:00"]
] as const)("does not turn part of an original temporal operand into a medication amount: %s",(s,a,t,v,p)=>roundtrip(s,a,t,v,p,/^[ก-๙]/u.test(s)?"th":"en"));
it("uses the registered local date operand identity, not stock month positions",()=>{
 const locale="qow";
 registerMedicationLexerLocalePack({locale,apply:tokens=>[...tokens],dateLexicon:{
  governors:[{surface:"uponish",relation:"event"}],months:[{month:10,forms:["leafmonth"]}],
  namedLayouts:[["day",{literal:"ofish"},"month",{literal:","},"year"]]}});
 roundtrip("Take 1 tablet uponish 5 ofish leafmonth, 2026 at 08:00 and 2 at 20:00",[1,2],15,8,"2026-10-05T08:00:00",locale);
});
