import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,toFhirR5Dosages} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
function wires(s:string,locale:string){
 const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);
}
type Visit=readonly [number,string,string];
function clinical(s:string,locale:string,expected:readonly Visit[],choice:boolean){
 const check=(w:ReturnType<typeof wires>[number])=>{
  const ms=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(ms.map(m=>[m.amounts[0]?.quantity?.value,m.amounts[0]?.quantity?.unit,
   m.schedule?.recurrence?.clocks?.[0]?.slice(0,5)??m.schedule?.recurrence?.anchors?.[0]])).toEqual(expected);
  if(choice){expect(()=>calculateTotalUnits({...q,dosage:w})).toThrow();
   for(const m of ms){const c=m.choice!;expect(c).toBeTruthy();expect(calculateTotalUnits({...q,dosage:w,alternativeChoices:{[c.groupId]:c.branchId}}).totalUnits).toBe(2*m.amounts[0].quantity!.value!);}
  }else if(expected.every(m=>m[1]===expected[0][1]))expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2*expected.reduce((n,m)=>n+m[0],0));
 };
 for(const w of wires(s,locale)){check(w);for(const l of ["en","th"])for(const c of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(c);}
}
const cases:readonly [string,string,readonly Visit[],boolean][]=[
 ["Take 1 tablet at 08:00 and 2 at 20:00","en",[[1,"tab","08:00"],[2,"tab","20:00"]],false],
 ["Take 2 tablets in the morning, 1 in the evening","en",[[2,"tab","MORN"],[1,"tab","EVE"]],false],
 ["กิน 1 เม็ด ตอนเช้า และ 2 ตอนเย็น","th",[[1,"tab","MORN"],[2,"tab","EVE"]],false],
 ["Choose one: Take one tablet in the morning or two at bedtime","en",[[1,"tab","MORN"],[2,"tab","HS"]],true],
 ["Take a tablet at 08:00 and half in the evening","en",[[1,"tab","08:00"],[0.5,"tab","EVE"]],false],
 ["Take 1 tablet at 08:00 and take 2 capsules at noon and 3 at 20:00","en",[[1,"tab","08:00"],[2,"cap","NOON"],[3,"cap","20:00"]],false],
 ["Take 1 tablet at 08:00 and 2 capsules at 20:00","en",[[1,"tab","08:00"],[2,"cap","20:00"]],false]
];
it.each(cases)("the actual coordinated visit retains its own amount and fills only the missing form: %s",clinical);
it.each(["2 at 20:00","Take 1 tablet at 08:00. 2 at 20:00","Take 1 tablet at 08:00; and 2 at 20:00",
 "Do not take 1 tablet at 08:00 and 2 at 20:00","Instill 1 drop in the right eye at 08:00 and 2 at 20:00",
 "Take 1 tablet at 08:00 and 2 hours later","Take 1 tablet at noon and rinse mouth, then 2 at 20:00",
 "Take 1 tablet as needed for fever and 2 at 20:00"])("cannot create a two-unit visit without a licensed local antecedent: %s",s=>{
 for(const w of wires(s,"en"))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations)
  .some(m=>m.amounts?.some(a=>a.quantity?.value===2))).toBe(false);
});

it.each([
 ["Take 1 tablet at 8 am and 12 pm and 2 at 8 pm", [[1,["08:00","12:00"]],[2,["20:00"]]],8],
 ["Take 1 tablet at 8 am and 2 pm",[[1,["08:00","14:00"]]],4]
] as const)("a numeral inside a written clock is never a second dosage amount: %s",(s,visits,total)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).map(m=>[m.amounts[0]?.quantity?.value,
   m.schedule?.recurrence?.clocks?.map(c=>c.slice(0,5))])).toEqual(visits);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
 };
 for(const w of wires(s,"en")){check(w);for(const l of ["en","th"])for(const c of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(c);}
});

it.each([
 ["Take 2 tablets in the morning and 3 in the evening for one week","en"],
 ["กิน 2 เม็ดตอนเช้าและ 3 ตอนเย็น 1 สัปดาห์","th"]
])("the selected terminal nominal can share its own duration, not its amount: %s",(s,locale)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const ms=importCanonicalCourse(w).stages.flatMap(stage=>stage.administrations);
  expect(ms.map(m=>[m.amounts[0]?.quantity?.value,m.schedule?.recurrence?.anchors?.[0]])).toEqual([[2,"MORN"],[3,"EVE"]]);
  expect(calculateTotalUnits({...q,durationValue:14,dosage:w}).totalUnits).toBe(35);
 };
 for(const w of wires(s,locale)){check(w);for(const l of ["en","th"])for(const c of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(c);}
});
