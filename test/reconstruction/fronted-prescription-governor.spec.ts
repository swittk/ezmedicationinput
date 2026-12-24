import {expect,it} from "vitest";
import {calculateTotalUnits,FhirPeriodUnit,formatSig,importCanonicalCourse,parseSig,toFhirR5Dosages} from "../../src";
const week={orderedAt:"2026-09-28T00:00:00Z",from:"2026-09-28T00:00:00Z",timeZone:"UTC",durationUnit:FhirPeriodUnit.Day,durationValue:7};
function wires(s:string){const p=parseSig(s);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
it.each([
 ["If dizzy, take 1 tablet on Mondays Wednesdays and Fridays, and 2 tablets on Saturdays",true],
 ["Take 1 tablet on Mondays Wednesdays and Fridays if dizzy, and 2 tablets on Saturdays",false],
 ["If dizzy, take 1 tablet on Mondays Wednesdays and Fridays. Take 2 tablets on Saturdays",false],
 ["If dizzy, take 1 tablet on Mondays Wednesdays and Fridays, and take 2 tablets on Saturdays",false]
] as const)("keeps the fronted predicate on its own verb and dependent quantities: %s",(source,shared)=>{
 const originals=wires(source),labels=new Set(originals.flatMap(w=>["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))));
 for(const w of [...originals,...[...labels].flatMap(wires)]){
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.map(r=>[r.amounts?.[0]?.quantity.value,r.schedule?.recurrence?.dayOfWeek])).toEqual([[1,["mon","wed","fri"]],[2,["sat"]]]);
  expect(rows.map(r=>r.predicate?.kind==="state"?r.predicate.finding?.code:undefined)).toEqual(["404640003",shared?"404640003":undefined]);
  expect(calculateTotalUnits({...week,dosage:w,evaluateCondition:()=>false}).totalUnits).toBe(shared?0:2);
  expect(calculateTotalUnits({...week,dosage:w,evaluateCondition:()=>true}).totalUnits).toBe(5);
 }
});
