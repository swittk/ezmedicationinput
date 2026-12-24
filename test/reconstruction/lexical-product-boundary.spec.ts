import {it,expect} from "vitest";
import {AdviceArgumentRole,parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
it.each([["Take 5 mL of syrup twice daily.","syrup",5,20],["รับประทานยาน้ำเชื่อม 5 มิลลิลิตร วันละ 2 ครั้ง","syrup",5,20],["Take 2 mL oral suspension at noon.","oral-suspension",2,4]] as const)(
 "a genuine medication-prefix noun retains its complete original form: %s",(source,id,amount,units)=>{
 function original(w:ReturnType<typeof wires>[number],l:string){const a=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);
  expect(a.flatMap(m=>m.amounts??[]).map(x=>[x.quantity.value,x.quantity.unit]),l).toEqual([[amount,"mL"]]);
  const meds=a.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).filter(f=>f.predicate.lemma==="take");
  expect(meds).toHaveLength(1);expect(meds[0].args.filter(n=>n.role==="material").map(n=>n.conceptId),l).toEqual([id]);
  expect(calculateTotalUnits({dosage:w,orderedAt:"2027-01-04",from:"2027-01-04",timeZone:"UTC",durationValue:2,durationUnit:"d"}).totalUnits,l).toBe(units);
 }
 for(const w of wires(source)){original(w,source);for(const language of ["en","th"]){const l=formatSig(w,"long",{locale:language,realizationMode:"normalized"});for(const c of wires(l,language))original(c,l);}}
});
it("a generic medication or a different genuine substance does not acquire that pharmaceutical form",()=>{
 for(const s of ["รับประทานยา 1 เม็ด ทุกวัน","ดื่มน้ำ 30 มิลลิลิตร","รับประทานยานี้ตอนเที่ยง"]){
  const c=parseSig(s,{locale:"th"}).meta.canonical.course!;expect(c.stages.flatMap(x=>x.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(f=>f.args.some(a=>a.conceptId==="syrup")),s).toBe(false);
 }
});

it("a caller declaring the same complete noun in a different role does not get the stock product",()=>{
 const source="รับประทานยาน้ำเชื่อม 5 มิลลิลิตร วันละ 2 ครั้ง";
 const course=parseSig(source,{locale:"th",instructionConceptMap:{"ยาน้ำเชื่อม":{role:AdviceArgumentRole.Condition,code:"clinic-condition",display:"condition"}}}).meta.canonical.course!;
 const args=course.stages.flatMap(s=>s.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]).flatMap(a=>a.args);
 expect(args.filter(a=>a.role===AdviceArgumentRole.Material).map(a=>a.conceptId)).not.toContain("syrup");
});
