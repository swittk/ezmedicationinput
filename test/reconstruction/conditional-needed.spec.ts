import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
const from="2027-01-04T00:00:00Z",query={from,orderedAt:from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,eventClock:{NOON:"12:00"}};
function tapes(source:string){
 const p=parseSig(source),c=p.meta.canonical.course!;
 return [p,...(["en","th"] as const).map(locale=>parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))]
  .flatMap(v=>[v.meta.canonical.course!,v.fhir,v.fhirNext,toFhirR5Dosages(v.fhir,v.course)].map(w=>structuredClone(w)));
}
it("an actual IF + Needed condition is an ordinary need, with optional independent reason and the true local medication",()=>{
 for(const [s,n,pain] of [
  ["Take 1 tablet at noon if needed.",1,false],["If needed, take 1 tablet at noon.",1,false],["หากจำเป็น กิน 1 เม็ดตอนเที่ยง.",1,false],
  ["If needed for pain, take 2 tablets at noon.",2,true]
 ] as const)for(const dosage of tapes(s)){
  const row=importCanonicalCourse(dosage).stages.flatMap(k=>k.administrations).find(r=>r.amounts?.length)!;
  expect(row.asNeeded).toBe(true);expect(row.amounts![0].quantity.value).toBe(n);expect(row.predicate).toBeUndefined();
  expect(row.syntax?.prn?.reasons?.[0]?.coding?.code).toBe(pain?"22253000":undefined);
  expect(calculateTotalUnits({...query,dosage})).toMatchObject({totalUnits:7*n,quantityKind:"maximum"});
 }
});
it("Unless and Only If preserve their authored predicate and never become an unqualified PRN",()=>{
 for(const [head,kind] of [["unless","not"],["only if","state"]] as const)for(const dosage of tapes("Take 1 tablet at noon "+head+" needed.")){
  const r=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations).find(m=>m.amounts?.length)!;
  expect(r.asNeeded).not.toBe(true);expect(r.predicate?.kind).toBe(kind);
 }
});
it("does not treat a shadowed stock Needed term or a different clinical condition as unspecified need",()=>{
 for(const o of [{instructionConceptMap:{needed:{code:"equipment",display:"custom equipment",role:"object" as const}}},{symptomMap:{needed:{text:"custom finding",coding:{system:"urn:clinic",code:"REAL"}}}}]){
  const c=parseSig("Take 1 tablet at noon if needed.",o).meta.canonical.course!;
  expect(c.stages.flatMap(s=>s.administrations).some(r=>r.asNeeded&&!r.syntax?.prn?.reason?.coding)).toBe(false);
 }
});
