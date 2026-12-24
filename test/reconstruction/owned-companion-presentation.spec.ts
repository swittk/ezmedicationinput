import {it,expect} from "vitest";
import {AdviceArgumentRole,calculateTotalUnits,formatSig,importCanonicalCourse,parseSig,projectCanonicalCourse,toFhirR5Dosages,type ParseOptions} from "../../src";
const env={orderedAt:"2027-01-04",from:"2027-01-04",timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
const wires=(s:string,options:ParseOptions)=>{const p=parseSig(s,options);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));};
type Wire=ReturnType<typeof wires>[number];
function all(source:string,check:(w:Wire,l:string)=>void,options:ParseOptions={}){for(const w of wires(source,options)){check(w,source);for(const locale of ["en","th"]){const l=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const q of wires(l,{...options,locale}))check(q,l);}}}
it.each(["Take 1 tablet with water once daily or take 2 tablets with milk twice daily.","กิน 1 เม็ดพร้อมน้ำ วันละ 1 ครั้ง หรือ กิน 2 เม็ดพร้อมนม วันละ 2 ครั้ง."])("keeps each prepositional phrase on its own alternative through fresh labels: %s",source=>{
 all(source,(w,l)=>{const c=importCanonicalCourse(w),r=c.stages.flatMap(s=>s.administrations),f=projectCanonicalCourse(c).fhir;
  expect(r.map(m=>m.amounts?.[0].quantity.value),l).toEqual([1,2]);expect(r.map(m=>m.schedule?.recurrence?.frequency),l).toEqual([1,2]);
  expect(r[0].choice?.groupId,l).toBeTruthy();expect(r[1].choice?.groupId,l).toBe(r[0].choice?.groupId);expect(r[1].choice?.branchId,l).not.toBe(r[0].choice?.branchId);
  for(const [i,id] of ["water","milk"].entries()) expect(JSON.stringify(f[i].additionalInstruction),l).toContain('"valueString":"'+id+'"');
 });
});
it("an entire caller-selected Substance does not split to make a calendar or a second action",()=>{
 const opts={instructionConceptMap:{"food or milk every morning":{role:AdviceArgumentRole.Substance,code:"clinic-blend",display:"Eight Hour Blend"}}};
 all("Take 1 tablet with food or milk every morning",(w,l)=>{const c=importCanonicalCourse(w),r=c.stages.flatMap(s=>s.administrations),f=projectCanonicalCourse(c).fhir;
  expect(r.flatMap(x=>x.amounts??[]).map(x=>x.quantity.value),l).toEqual([1]);expect(r.some(x=>x.schedule?.recurrence?.anchors?.length),l).toBe(false);
  expect(JSON.stringify(f[0].additionalInstruction),l).toContain('"valueString":"clinic-blend"');
 },opts);
});
it("preserves the measured companion without counting it as, or instead of, the tablet",()=>{
 all("Take 2 tablets at noon with 30 mL water.",(w,l)=>{const c=importCanonicalCourse(w),a=c.stages.flatMap(s=>s.administrations);
  expect(a.flatMap(x=>x.amounts??[]).map(x=>x.quantity.value),l).toEqual([2]);expect(calculateTotalUnits({...env,dosage:w}).totalUnits,l).toBe(4);
  const f=projectCanonicalCourse(c).fhir;expect(f[0].additionalInstruction?.[0].text,l).toMatch(/30/);expect(JSON.stringify(f[0].additionalInstruction),l).toContain('"valueString":"water"');
 });
});
it("a rich original primary renders its own argument once; changed detached advice stays visible",()=>{
 all("Swallow 1 tablet with water twice daily.",(w,l)=>{const a=importCanonicalCourse(w).stages[0].administrations;
  expect(a.flatMap(x=>x.amounts??[]).map(x=>x.quantity.value),l).toEqual([1]);expect(calculateTotalUnits({...env,dosage:w}).totalUnits,l).toBe(4);
 });
 const edit=structuredClone(parseSig("Take 1 tablet with water at noon.").fhir);edit[0].additionalInstruction![0].text="Avoid grapefruit.";
 expect(formatSig(edit,"long",{locale:"en",realizationMode:"normalized"})).toMatch(/avoid grapefruit/i);
});
