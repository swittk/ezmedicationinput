import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDosesDetailed} from "../../src";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
function administrations(w:Parameters<typeof importCanonicalCourse>[0]){
 return importCanonicalCourse(w).stages.flatMap(s=>s.administrations).map(m=>({amounts:m.amounts,target:m.target,method:m.method,
  recurrence:m.schedule?.recurrence,eligibility:m.predicate,choice:m.choice?true:undefined}));
}
const sources=["Take 1 tablet at 08:30","Take 1 tablet daily","From 4 December 2026, instill 1 drop in both eyes daily at 08:00",
 "Take 1 tablet every 6 hours for 3 days","Take 1 tablet every 6 hours","Take 1 tablet at noon and take 2 tablets at 20:00",
 "รับประทานครั้งละ 1 เม็ด ทุกวัน","If pulse < 60, take 1 tablet every evening"];
it.each(sources)("a final comma preserves a completed source, but grants no right operand: %s",s=>{
 const ordinary=parseSig(s),marked=parseSig(s+", ");
 const expected=wires(ordinary),actual=wires(marked);
 expect(administrations(expected[0]).some(a=>a.amounts?.some(b=>b.quantity?.value===1))).toBe(true);
 for(let i=0;i<expected.length;i++){
  expect(administrations(actual[i])).toEqual(administrations(expected[i]));
  for(const locale of ["en","th"] as const){
   const label=(w:typeof actual[number])=>formatSig(w,"long",{locale,realizationMode:"normalized"});
   expect(label(actual[i])).toBe(label(expected[i]));
  }
 }
});
it("does not turn a pending guard or a signed restriction into a positive medication",()=>{
 for(const s of ["If pulse < 60,","Do not take 1 tablet daily,"]){
  const p=parseSig(s);for(const w of wires(p)){
   const o={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:4};
   expect(nextDueDosesDetailed(w,o)).toHaveLength(0);
  }
 }
});
