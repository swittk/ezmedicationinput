import {expect,it} from "vitest";
import {registerMedicationLanguagePack,parseSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages} from "../../src";
import {bare,installed,locale,negative} from "./scope-language-fixture";
const env={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,eventClock:{NOON:"12:00"}};
function views(s:string,loc=locale){const p=parseSig(s,{locale:loc});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
const rows=(w:ReturnType<typeof views>[number])=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
it("registers fresh original negative and indication sources without replacing the existing grammatical ownership, or leaking them into other locales",()=>{
 registerMedicationLanguagePack(bare);
 for(const w of views(negative))expect(rows(w).flatMap(r=>r.syntax?.instructionGraph?.actions??[]).some(a=>a.polarity==="negate")).toBe(false);
 registerMedicationLanguagePack(installed);
 for(const w of views(negative)){
  const clauses=rows(w),warning=clauses.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.polarity==="negate");
  expect(warning?.predicate?.lemma).toBe("take");expect(warning?.args.some(a=>a.quantity?.value===2)).toBe(true);
  expect(clauses.flatMap(r=>r.amounts??[]).map(a=>a.quantity.value)).toEqual([1]);
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(2);
 }
 for(const w of views("teku un pilu ava mor."))expect(rows(w).find(x=>x.amounts?.length)?.asNeeded).toBe(true);
 for(const w of views("teku un pilu tem headache.")){
  const m=rows(w).find(x=>x.amounts?.length);expect(m?.asNeeded).toBe(true);
  expect(m?.syntax?.prn?.reasons?.[0]).toMatchObject({coding:{code:"25064002"},triggerPhase:"onset"});}
 for(const s of ["teku un pilu tem.","naka ve florn. teku un pilu at noon."]){
  for(const w of views(s)){const m=rows(w).find(x=>x.amounts?.length);expect(m?.asNeeded).not.toBe(true);
   expect(rows(w).flatMap(x=>x.syntax?.instructionGraph?.actions??[]).some(a=>a.polarity==="negate")).toBe(false);}}
 for(const w of views("naka ve take 2 tablets. Take 1 tablet at noon.","en"))expect(rows(w).flatMap(r=>r.syntax?.instructionGraph?.actions??[]).some(a=>a.polarity==="negate")).toBe(false);
 registerMedicationLanguagePack({...bare,prohibitions:[{surface:"noka"}]});
 for(const w of views(negative))expect(rows(w).flatMap(r=>r.syntax?.instructionGraph?.actions??[]).some(a=>a.polarity==="negate")).toBe(false);
});
