import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const from="2026-01-05T00:00:00Z",q={from,orderedAt:from,durationValue:3,durationUnit:"d" as const,limit:4,timeZone:"UTC"};
function forms(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>structuredClone(x));}

it.each([
 ["Take 600 mg daily in two or four divided doses. Take 100 mg at noon.","choice",true],
 ["รับประทาน 600 มก. แบ่งเป็น 2-4 ครั้ง วันละครั้ง. รับประทาน 100 มก. ตอนเที่ยง","range",true],
 ["Take 600 mg in 2-4 divided doses. Take 100 mg at noon.","range",false],
] as const)("keeps count choice distinct from an ordered count range and never schedules the gross: %s",(source,kind,period)=>{
 const check=(w:ReturnType<typeof forms>[number])=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(rows).toHaveLength(2);
  const [pending,independent]=rows;const instruction=pending.syntax?.additionalInstructions?.find(i=>i.attachment==="administration"&&i.unresolvedPartition);
  expect(instruction?.unresolvedPartition).toMatchObject({counts:{kind,first:2,second:4},gross:{value:600,unit:"mg"}});
  expect(instruction?.unresolvedPartition?.interval).toEqual(period?{period:1,periodUnit:"d"}:undefined);
  expect(pending.amounts??[]).toHaveLength(0);expect(pending.schedule).toBeUndefined();
  expect(independent.amounts?.[0].quantity).toMatchObject({value:100,unit:"mg"});
  const due=nextDueDosesDetailed(w,q);expect(due).toHaveLength(4);
  expect(due.map(d=>[d.time.slice(11,16),d.administration.amounts?.[0].quantity?.value])).toEqual(Array(4).fill(["12:00",100]));
  expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
 };
 for(const w of forms(parseSig(source))){check(w);
  for(const locale of ["en","th"] as const){
   const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(locale==="th")expect(label).not.toMatch(/ครั้งละ\s*600/);
   for(const fresh of forms(parseSig(label,{locale})))check(fresh);
  }
 }
});
it("does not replay the old unknown divisor after the FHIR instruction's authored wording is replaced",()=>{
 const p=parseSig("Take 600 mg daily in two or four divided doses.");
 for(const w of [structuredClone(p.fhir),structuredClone(p.fhirNext)]){
  const row=Array.isArray(w)?w[0]:w.step![0].component![0];
  row.additionalInstruction![0].text="Verify the amount with the pharmacy";
  expect(importCanonicalCourse(w).stages[0].administrations[0].syntax?.additionalInstructions?.[0].unresolvedPartition).toBeUndefined();
  const label=formatSig(w,"long",{locale:"en",realizationMode:"normalized"});
  expect(label).toContain("Verify the amount with the pharmacy");expect(label).not.toContain("600 mg");
  expect(nextDueDosesDetailed(w,q)).toEqual([]);
 }
});
