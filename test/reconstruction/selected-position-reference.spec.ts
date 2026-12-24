import {it,expect} from "vitest";
import {calculateTotalUnits,formatSig,parseSig,importCanonicalCourse,nextDueDoses,toFhirR5Dosages} from "../../src";
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:4};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
function each(s:string,check:(w:ReturnType<typeof wires>[number])=>void){
 for(const w of wires(parseSig(s,{locale:/[ก-๛]/u.test(s)?"th":"en"}))){check(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const cold of wires(parseSig(label,{locale})))check(cold);}}
}
it.each([
 ["Take 1 tablet at 08:00 for 1 day. Then take 2 tablets at the same times.",3,["08:00"]],
 ["Take 1 tablet at 08:00 and 20:00 for 1 day, then take 2 tablets at those times thereafter.",6,["08:00","20:00"]],
 ["กิน 1 เม็ด เวลา 08:00 เป็นเวลา 1 วัน จากนั้นกิน 2 เม็ด เวลาเดิม",3,["08:00"]]
] as const)("uses exactly the preceding named positions, without borrowing amount or course: %s",(s,total,clocks)=>{
 each(s,w=>{const stages=importCanonicalCourse(w).stages;expect(stages).toHaveLength(2);
  const b=stages[1].administrations[0];expect(b.amounts?.[0].quantity?.value).toBe(2);expect(b.schedule?.recurrence?.clocks?.map(c=>c.slice(0,5))).toEqual(clocks);
  expect(b.schedule?.recurrence?.courseLength).toBeUndefined();expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);});
});
it("retains a real successor's separate finite extent",()=>each("Take 1 tablet at noon for 1 day, then take 2 tablets at the same times for 3 days.",w=>{
 expect(calculateTotalUnits({...q,durationValue:7,dosage:w}).totalUnits).toBe(7);
 const second=importCanonicalCourse(w).stages[1].administrations[0];expect(second.schedule?.recurrence?.anchors).toEqual(["NOON"]);
 expect(second.schedule?.recurrence?.courseLength).toMatchObject({value:3});
}));
it.each([
 ["Take 2 tablets at the same times.",[]],
 ["Take 1 tablet once now, then take 2 tablets at the same times.",["2027-01-04T00:00"]],
 ["Take 1 tablet at noon as needed for pain for 1 day, then take 2 tablets at those times.",["2027-01-04T12:00"]]
] as const)("keeps the reference, without inventing a successor appointment: %s",(s,due)=>each(s,w=>{
 const a=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);const m=a[a.length-1];expect(m.amounts?.[0]?.quantity?.value).toBe(2);
 expect(m.schedule).toBeUndefined();expect(m.provisionalSchedule?.code?.text).toBeTruthy();
 expect(nextDueDoses(w,q).map(t=>t.slice(0,16))).toEqual(due);expect(()=>calculateTotalUnits({...q,dosage:w})).toThrow();
}));
it("uses an overt replacement's own new quantity at the original clocks",()=>each("Take 1 tablet at 08:00 for 1 day, then increase to 2 tablets at the same times.",w=>{
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(3);
}));
it("does not silently weaken an authored once-daily count to two prior clocks",()=>each("Take 1 tablet at 08:00 and 20:00 for 1 day, then take 2 tablets once daily at the same times.",w=>{
 expect(()=>calculateTotalUnits({...q,dosage:w})).toThrow();
}));
it("allows the calendar day to distribute over its two genuine previous visits",()=>each("Take 1 tablet at 08:00 and 20:00 for 1 day, then take 2 tablets daily at the same times.",w=>{
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(6);
}));
it("only the genuine local replacement and definite position can consume the previous regimen at a hard boundary",()=>each("Take half a tablet at 07:00 and 19:00 for 7 days; increase to one tablet at the same times thereafter.",w=>{
 const [first,second]=importCanonicalCourse(w).stages;expect(first.administrations[0].amounts?.[0].quantity?.value).toBe(.5);
 expect(second.administrations[0].schedule?.recurrence?.clocks?.map(c=>c.slice(0,5))).toEqual(["07:00","19:00"]);
 expect(calculateTotalUnits({...q,durationValue:10,dosage:w}).totalUnits).toBe(13);
}));
it("a reference is resolved to ordinary editable successor positions, not a stale rendering recipe",()=>{
 const p=parseSig("Take 1 tablet at 08:00 for 1 day, then take 2 tablets at those times.");
 for(const w of [JSON.parse(JSON.stringify(p.fhir)),JSON.parse(JSON.stringify(p.fhirNext))]){
  (Array.isArray(w)?w[1]:w.step[1].component[0]).timing.repeat.timeOfDay=["09:30:00"];
  for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
   for(const c of wires(parseSig(label,{locale})))expect(nextDueDoses(c,{...q,limit:2}).map(x=>x.slice(0,16))).toEqual(["2027-01-04T08:00","2027-01-05T09:30"]);}
 }
});
it("reuses the real number of positions in a mixed conjunctive visit series",()=>each("Take half a tablet at 07:00, noon and 19:00 for 7 days; increase to one tablet at the same times thereafter.",w=>{
 const [a,b]=importCanonicalCourse(w).stages;expect(a.administrations[0].amounts?.[0].quantity?.value).toBe(.5);
 expect(b.administrations[0].schedule?.recurrence?.anchors).toEqual(["NOON"]);
 expect(calculateTotalUnits({...q,durationValue:10,dosage:w}).totalUnits).toBe(19.5);
}));
