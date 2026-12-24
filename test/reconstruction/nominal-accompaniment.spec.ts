import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses,AdviceArgumentRole} from "../../src";

const days={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
it.each([
 ["1 tab PO with milk TID",6,false,true],["1 เม็ด กับนม วันละ 3 ครั้ง",6,false,false],
 ["1 tablet at noon with milk",2,true,false],["1 tab TID with a small amount of water",6,false,false],
 ["1 tab PO at noon. With milk.",2,true,true]
] as const)("keeps original nonmedication accompaniment on the measured noun and its cold labels: %s",(text,count,noon,oral)=>{
 const p=parseSig(text),water=text.includes("water");
 const check=(view:ReturnType<typeof wires>[number])=>{
  const meds=importCanonicalCourse(view).stages.flatMap(s=>s.administrations).filter(m=>m.amounts?.length);
  expect(meds).toHaveLength(1);expect(meds[0].amounts![0].quantity).toMatchObject({value:1,unit:"tab"});
  expect(meds[0].method?.coding?.length??0).toBe(0);
  if(oral)expect(meds[0].route?.coding?.[0]?.code).toBe("26643006");
  expect(calculateTotalUnits({...days,dosage:view}).totalUnits).toBe(count);
  const dates=nextDueDoses(view,{...days,limit:count});expect(dates.length).toBe(count);
  if(noon)expect(dates.every(d=>d.slice(11,16)==="12:00")).toBe(true);
  const notes=meds[0].additionalInstructions??[];expect(notes).toHaveLength(1);
  expect(notes[0].coding).toBeUndefined();expect(notes[0].text).toMatch(water?/water|น้ำ/iu:/milk|นม/iu);
 };
 const seen=new Set<string>();for(const w of wires(p)){check(w);for(const locale of ["en","th"]){
   const s=formatSig(w,"long",{locale,realizationMode:"normalized"});
   expect(s).toMatch(locale==="th"?(water?/น้ำเล็กน้อย/u:/นม/u):(water?/small amount of water/iu:/milk/iu));
   if(seen.has(s))continue;seen.add(s);const reopened=parseSig(s,{locale});expect(reopened.meta.leftoverText).toBeUndefined();for(const v of wires(reopened))check(v);
 }}
});
it("attaches a detached original WITH only to the local completed medication, never a new one",()=>{
 const p=parseSig("1 tab PO at noon. With milk. Give 2 tablets TID.");
 for(const w of wires(p)){const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(m=>m.amounts?.length);
  expect(rows.map(m=>m.amounts![0].quantity.value)).toEqual([1,2]);
  expect(rows[0].additionalInstructions?.[0]?.text).toMatch(/milk/i);expect(rows[1].additionalInstructions?.length??0).toBe(0);
 }
 for(const t of ["With milk.","2 tablets with milk","30 mL water with milk","Do not take 2 tablets at noon. With milk."]){
  for(const w of wires(parseSig(t)))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(m=>m.amounts??[]),t).toEqual([]);
 }
 const unrelated=parseSig("1 tablet at noon. Wash hands. With milk.");
 expect(unrelated.fhir.some(r=>r.doseAndRate?.length&&r.additionalInstruction?.some(i=>/milk/i.test(i.text??"")))).toBe(false);
 const cap=parseSig("1 tab PO with 30 mL water TID");
 expect(cap.fhir.flatMap(r=>r.doseAndRate??[]).some(r=>r.doseQuantity?.unit==="mL")).toBe(false);
 const nonmaterial=parseSig("1 tablet PO with clinic beverage at noon",{instructionConceptMap:{"clinic beverage":{code:"elbow",role:AdviceArgumentRole.Site}}});
 expect(nonmaterial.fhir.flatMap(r=>r.additionalInstruction??[]).some(i=>i.text?.includes("clinic beverage"))).toBe(false);
});
