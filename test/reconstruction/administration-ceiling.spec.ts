import {it,expect} from "vitest";
import {calculateTotalUnits,parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const query={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:1,durationUnit:"d" as const,patientWeightKg:20};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
type Wire=ReturnType<typeof wires>[number];
function checkEvery(raw:string,check:(w:Wire)=>void){for(const wire of wires(raw)){check(wire);
 for(const locale of ["en","th"])for(const detached of wires(formatSig(wire,"long",{locale,realizationMode:"normalized"}),locale))check(detached);}}
it.each([["per dose","administration",40],["per day","period",20]] as const)("a medical quantity %s has its own original denominator, not another visit or default day",(suffix,scope,total)=>{
 checkEvery("Take 1–2 mg/kg at 08:00 and 20:00, maximum 1 mg/kg "+suffix,w=>{const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const row=rows.find(r=>r.amounts?.[0]?.range)!;expect(row.amounts![0].range).toMatchObject({low:{value:1,unit:"mg/kg"},high:{value:2,unit:"mg/kg"}});
  expect(row.limits).toMatchObject([{scope,amount:{value:1,unit:"mg/kg"}}]);expect(row.schedule?.recurrence?.clocks).toEqual(["08:00:00","20:00:00"]);
  if(scope==="administration")expect(row.limits![0].period).toBeUndefined();
  expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(total);});
});
it("an actual following limit shares the selected clock alternatives; the independent noon dose does not inherit it",()=>{
 checkEvery("Take 1 tablet at 08:00 or 20:00; maximum 2 tablets per dose. Take 2 tablets at noon.",w=>{
  const r=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),choices=r.filter(m=>m.choice),ind=r.find(m=>!m.choice&&m.amounts?.length)!;
  expect(ind.amounts![0].quantity).toMatchObject({value:2,unit:"tab"});expect(ind.limits?.length??0).toBe(0);
  expect(choices.map(v=>v.schedule?.recurrence?.clocks)).toEqual([["08:00:00"],["20:00:00"]]);for(const m of choices){
   expect(m.limits).toMatchObject([{scope:"administration",amount:{value:2,unit:"tab"}}]);const a=m.choice!;
   expect(calculateTotalUnits({...query,dosage:w,alternativeChoices:{[a.groupId]:a.branchId}}).totalUnits).toBe(3);}
 });
});
it.each([["maximum 1–3 tablets per dose","quantity"],["maximum 3 doses per dose","count"]] as const)(
 "preserves unresolved per-administration wording without treating a range or number of visits as medicine: %s",(cap,kind)=>{
 checkEvery("Take 1 tablet every 8 hours, "+cap,w=>{const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(m=>m.amounts?.length)!;
  expect(a.limits).toMatchObject([{scope:"administration",valueAsText:kind,text:cap}]);expect(a.limits![0].amount).toBeUndefined();expect(a.limits![0].count).toBeUndefined();
  expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(3);});});
