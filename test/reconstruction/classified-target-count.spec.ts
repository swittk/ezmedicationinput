import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,FhirPeriodUnit,RouteCode,type ParseOptions} from "../../src";
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:FhirPeriodUnit.Day};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
const cases=[
 ["พ่นเข้ารูจมูกข้างละ 2 ครั้ง วันละครั้ง.","244506005","spray",2,1,8],
 ["Instill in each eye 2 times at noon.","40638003","drop",2,undefined,8],
 ["Spray 1 spray into each nostril 2 times daily.","244506005","spray",1,2,8]
] as const;
it.each(cases)("only the actual anatomical and count daughters bind the quantity: %s",(s,code,unit,n,frequency,total)=>{
 function assertSelected(w:ReturnType<typeof wires>[number]){const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),r=rows.find(x=>x.amounts?.length);
  expect(r?.target?.coding?.[0]?.code).toBe(code);expect(r?.amounts?.[0].quantity).toMatchObject({unit,value:n});expect(r?.schedule?.recurrence?.frequency).toBe(frequency);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);}
 for(const w of wires(s)){assertSelected(w);for(const locale of ["en","th"])for(const cold of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))assertSelected(cold);}
});
it.each(["Spray both nostrils 2 times daily.","Instill into each eye 2.5 times daily.","Spray into each nostril daily 2 times.","Apply each elbow 2 times daily.","Wash each eye 2 times daily. Take 1 tablet at noon.","Do not instill into each eye 2 times daily. Take 1 tablet at noon."])("cannot invent a positive unit for %s",s=>{
 for(const w of wires(s)){const a=importCanonicalCourse(w).stages.flatMap(x=>x.administrations).flatMap(r=>r.amounts??[]);
  expect(a.map(x=>x.quantity?.unit)).toEqual(s.includes("1 tablet")?["tab"]:[]);if(s.includes("1 tablet"))expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2);}
});
it("draws the route unit from the caller's actual selected per-target form, not an alias of the same definition",()=>{
 const options:ParseOptions={siteCodeMap:{"clinic pair":{text:"paired recipient",perTargetText:"each clinic recipient",aliases:["each clinic recipient","all clinic recipients"],routeHint:RouteCode["Otic route"],administrationTargetCount:2}}};
 for(const [site,expected] of [["each clinic recipient",true],["all clinic recipients",false]] as const){
  const p=parseSig("Instill into "+site+" 2 times at noon.",options);
  for(const input of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)]){
   const row=importCanonicalCourse(input).stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length);
   if(expected){expect(row?.amounts?.[0].quantity).toMatchObject({value:2,unit:"drop"});expect(row?.route?.coding?.[0]?.code).toBe("10547007");}
   else expect(row).toBeUndefined();
  }
 }
});
