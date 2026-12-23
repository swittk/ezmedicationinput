import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,nextDueDoses} from "../../src";
const options={enableMealDashSyntax:true,context:{dosageForm:"tablet"}} as const;
const schedule={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
const scenarios=[
 {input:"0.5-0-1-2 before meals",positions:[[0.5,"ACM"],[1,"ACV"],[2,"HS"]],units:7,unit:"tab",hours:["07:30","18:00","22:00"],cold:true},
 {input:"2-3-0 หลังอาหาร",positions:[[2,"PCM"],[3,"PCD"]],units:10,unit:"tab",hours:["08:30","13:00"],cold:true},
 {input:"0-0-0-1 pc",positions:[[1,"HS"]],units:2,unit:"tab",hours:["22:00"],cold:true},
 {input:"1-0-1 mL",positions:[[1,"CM"],[1,"CV"]],units:4,unit:"mL",hours:["08:00","18:30"],cold:false},
 {input:"1-0-0-1 before meals. 2-3-0 after meals.",positions:[[1,"ACM"],[1,"HS"],[2,"PCM"],[3,"PCD"]],units:14,unit:"tab",hours:["07:30","08:30","13:00","22:00"],cold:false}
] as const;
for(const c of scenarios)it("real original positive slots, amount and visits: "+c.input,()=>{
 const p=parseSig(c.input,options);expect(p.meta.leftoverText).toBeFalsy();
 const expected=[4,5].flatMap(d=>c.hours.map(h=>Date.parse("2027-01-0"+d+"T"+h+":00Z")));
 const check=(w:Parameters<typeof importCanonicalCourse>[0])=>{
  const positions=importCanonicalCourse(w).stages.flatMap(s=>s.administrations.flatMap(a=>(a.schedule?.recurrence?.anchors??[]).map(e=>[a.amounts?.[0]?.quantity.value,e])));
  expect(positions).toEqual(c.positions);
  expect(calculateTotalUnits({...schedule,dosage:w})).toMatchObject({totalUnits:c.units,unit:c.unit});
  expect(nextDueDoses(w,{...schedule,limit:expected.length}).map(Date.parse)).toEqual(expected);
 };
 for(const wire of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  const w=JSON.parse(JSON.stringify(wire));check(w);
  if(c.cold)for(const locale of ["en","th"] as const){const cold=parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale});expect(cold.meta.leftoverText).toBeFalsy();check(cold.fhirNext);}
 }
});
it.each(["1-0-1 before breakfast","1-0-1 after use","1-0-1 later","2026-12-03","0-0-0-0 pc","1-0","1-2-3-4-5"])("an incompatible qualifier, disabled position or ISO date cannot become a selected local product: %s",s=>{
 const p=parseSig(s,options);expect(p.meta.leftoverText).toBeTruthy();expect(p.fhir.flatMap(r=>r.doseAndRate?.filter(d=>d.doseQuantity?.value!==undefined)??[])).toHaveLength(0);
});
it("source syntax is opt-in rather than an implicit interpretation of bare numbers",()=>{
 const p=parseSig("1-0-1 pc",{...options,enableMealDashSyntax:false});expect(p.fhir.flatMap(r=>r.doseAndRate?.filter(d=>d.doseQuantity?.value!==undefined)??[])).toHaveLength(0);
});
