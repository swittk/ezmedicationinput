import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
function routes(text:string){
 const raw=parseSig(text),c=raw.meta.canonical.course!;
 return [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))].flatMap(p=>
   [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w))));
}
const instant="2027-01-04T00:00:00Z";
function weekly(w:unknown):number|undefined{return calculateTotalUnits({dosage:w as Parameters<typeof importCanonicalCourse>[0],from:instant,orderedAt:instant,
 durationValue:7,durationUnit:"d",timeZone:"UTC",eventClock:{NOON:"12:00"}}).totalUnits;}
it("preserves the authored adjustment and its selected finding separately from the reason attached to the true medication",()=>{
 for(const s of ["Adjust according to headache take 2 tablets twice daily.","Take 2 tablets twice daily adjust according to headache.",
  "ปรับตามอาการปวดศีรษะ รับประทานครั้งละ 2 เม็ด วันละ 2 ครั้ง."])for(const w of routes(s)){
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const a=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="adjust");
  expect(a?.predicate.codings?.some(c=>c.code==="129426002")).toBe(true);expect(a?.args.find(a=>a.role==="object")?.coding?.code).toBe("25064002");
  expect(a?.args.some(a=>!!a.quantity)).toBe(false);
  const meds=rows.filter(r=>r.amounts?.length);expect(meds.map(m=>m.amounts![0].quantity.value)).toEqual([2]);
  expect(meds[0].asNeeded).toBe(true);expect(meds[0].syntax?.prn?.reason?.coding?.code).toBe("25064002");
  expect(meds[0].schedule?.recurrence?.frequency).toBe(2);
 }
 for(const w of routes("Take 2 tablets depending on headache.")){
  const r=importCanonicalCourse(w).stages[0].administrations[0];expect(r.amounts?.[0].quantity.value).toBe(2);expect(r.asNeeded).toBe(true);
  expect(r.syntax?.instructionGraph?.actions?.some(a=>a.predicate.lemma==="adjust")).not.toBe(true);
 }
});
it("signs the actual adjusted object rather than the following positive dose",()=>{
 for(const w of routes("Do not adjust according to headache. Take 1 tablet at noon.")){
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),neg=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate");
  expect(neg.map(a=>a.predicate.lemma)).toEqual(["adjust"]);expect(neg[0].args.find(a=>a.role==="object")?.coding?.code).toBe("25064002");
  expect(rows.filter(r=>r.amounts?.length).map(r=>r.amounts![0].quantity.value)).toEqual([1]);
  expect(rows.some(r=>r.asNeeded)).toBe(false);expect(weekly(w)).toBe(7);
 }
 const p=parseSig("Do not adjust according to headache take 2 tablets.").meta.canonical.course!;
 expect(p.stages.flatMap(s=>s.administrations).flatMap(r=>r.syntax?.instructionGraph?.actions??[]).some(a=>a.polarity==="negate"&&a.predicate.lemma==="take")).toBe(false);
});
