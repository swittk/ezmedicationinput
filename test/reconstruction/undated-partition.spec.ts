import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const from="2026-01-05T00:00:00Z",q={from,orderedAt:from,durationValue:3,durationUnit:"d" as const,limit:4,timeZone:"UTC"};
function forms(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>structuredClone(x));}
function* both(source:string){
 for(const w of forms(parseSig(source))){yield w;
  for(const locale of ["en","th"] as const){
   const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
   if(locale==="th")expect(label).not.toMatch(/ครั้งละ\s*(?:600|300)/);
   yield* forms(parseSig(label,{locale}));}}
}
it("retains the independent prescription's noon visits and does not count the undated gross amount as part of a complete supply",()=>{
 for(const w of both("Give 600 mg in three divided doses. Take 100 mg at noon.")){
  const [u,independent]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(u.amounts?.[0]?.quantity).toMatchObject({value:200,unit:"mg"});expect(u.schedule).toBeUndefined();
  expect(u.syntax?.additionalInstructions?.[0]?.undatedPartitionCount).toBe(3);
  expect(independent.amounts?.[0]?.quantity).toMatchObject({value:100,unit:"mg"});
  const visits=nextDueDosesDetailed(w,q);expect(visits).toHaveLength(4);for(const v of visits){
   expect(v.time.slice(11,16)).toBe("12:00");expect(v.administration.amounts?.[0]?.quantity?.value).toBe(100);}
  expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
 }
});
it("apportions both endpoints once without fabricating a cadence",()=>{
 for(const w of both("Take 300-600 mg in 3 divided doses.")){
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(rows).toHaveLength(1);
  expect(rows[0].amounts?.[0].range).toMatchObject({low:{value:100,unit:"mg"},high:{value:200,unit:"mg"}});
  expect(rows[0].schedule).toBeUndefined();expect(nextDueDosesDetailed(w,q)).toEqual([]);
 }
});
it("does not replay stale split wording after the owning FHIR note or amount has been edited",()=>{
 const p=parseSig("Take 600 mg in 3 divided doses.");
 for(const w of [structuredClone(p.fhir),structuredClone(p.fhirNext)]){
  const row=Array.isArray(w)?w[0]:w.step![0].component![0];
  row.doseAndRate![0].doseQuantity!.value=250;
  const live=formatSig(w,"long",{locale:"en",realizationMode:"normalized"});
  expect(live).toContain("750 mg");expect(live).not.toContain("600 mg");expect(parseSig(live).meta.canonical.course!.stages[0].administrations[0].amounts?.[0]?.quantity?.value).toBe(250);
  row.additionalInstruction![0].text="Verify with the dispensing clinic";
  const changed=formatSig(w,"long",{locale:"en",realizationMode:"normalized"});
  expect(changed).toContain("250 mg");expect(changed).toContain("Verify with the dispensing clinic");expect(changed).not.toContain("divided doses");
 }
});
it("keeps an undated split in short labels and respects a revised structured schedule",()=>{
 const p=parseSig("Take 600 mg in 3 divided doses.");
 for(const w of [structuredClone(p.fhir),structuredClone(p.fhirNext)]){
  const row=Array.isArray(w)?w[0]:w.step![0].component![0];
  for(const locale of ["en","th"] as const){
   const label=formatSig(w,"short",{locale,realizationMode:"normalized"});
   const [a]=importCanonicalCourse(parseSig(label,{locale}).fhirNext).stages[0].administrations;
   expect(a.amounts?.[0]?.quantity?.value).toBe(200);expect(a.schedule).toBeUndefined();
   expect(a.syntax?.additionalInstructions?.[0]?.undatedPartitionCount).toBe(3);
  }
  row.timing={repeat:{frequency:2,period:1,periodUnit:"d"}};
  for(const locale of ["en","th"] as const){
   const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
   const a=importCanonicalCourse(parseSig(label,{locale}).fhirNext).stages[0].administrations[0];
   expect(a.amounts?.[0]?.quantity?.value).toBe(200);expect(a.schedule?.recurrence).toMatchObject({frequency:2,period:1,periodUnit:"d"});
   expect(label).not.toContain("600");
  }
 }
});
it.each(["Take 600 mg in two or three divided doses.","Mix 600 mg in 3 divided doses.","Do not take 600 mg in 3 divided doses.","Split 1 tablet into three pieces."])("does not manufacture a 200mg per-part medication: %s",source=>{
 for(const w of forms(parseSig(source))){const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(m.some(a=>a.amounts?.some(v=>v.quantity?.value===200))).toBe(false);expect(nextDueDosesDetailed(w,q)).toEqual([]);}
});
