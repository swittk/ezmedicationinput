import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
function wires(t:string,locale?:string){const p=parseSig(t,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
function readings(source:string,review:(w:ReturnType<typeof wires>[number])=>void){
 const seen=new Set<string>(); for(const w of wires(source)){review(w);
  for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),key=locale+"|"+label;
   if(!seen.has(key)){seen.add(key);for(const cold of wires(label,locale))review(cold);}
  }}
}
it.each([["Mix 1 packet with 10 mL. of water, then drink it at noon.","packet",10,"with"],
 ["ผสม 1 ซองกับน้ำ 30 มิลลิลิตร จากนั้นดื่มตอนเที่ยง","sachet",30,"with"],
 ["Dissolve 1 tablet in water then drink it at noon.","tab",undefined,"in"]] as const)("retains the actual medium apart from the delivered preparation: %s",(s,unit,volume,relation)=>{
 readings(s,w=>{const members=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),m=members.find(a=>a.amounts?.length)!;
  expect(members.flatMap(a=>a.amounts?.map(x=>[x.quantity.value,x.quantity.unit])??[])).toEqual([[1,unit]]);
  const graph=m.syntax!.instructionGraph!,owners=graph.primaryOwnership!,q=owners.dose!,donor=graph.actions[q.actionIndex];
  expect(donor.args[q.argumentIndex].quantity).toMatchObject({value:1,unit});expect(graph.actions[owners.administrationActionIndex!].predicate.lemma).toBe("drink");
  const water=donor.args.find(a=>a.conceptId==="water");
  expect(water?.relation).toBe(relation);if(volume===undefined)expect(water?.quantity).toBeUndefined();else expect(water?.quantity).toMatchObject({value:volume,unit:"mL"});
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(2);expect(nextDueDoses(w,env).map(t=>t.slice(11,16))).toEqual(["12:00","12:00"]);
 });
});
it("a named independent dose is not the preparation or the vehicle",()=>{readings("Mix 2 sachets with 30 mL water then give dopamine 3 mg at noon",w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),acts=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
 expect(rows.flatMap(a=>a.amounts?.map(x=>[x.quantity.value,x.quantity.unit])??[])).toEqual([[3,"mg"]]);
 expect(acts.some(a=>a.predicate.lemma==="mix"&&a.args.some(x=>x.quantity?.value===2&&x.quantity.unit==="sachet")&&a.args.some(x=>x.conceptId==="water"&&x.quantity?.value===30&&x.quantity.unit==="mL"))).toBe(true);
 expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(6);
});});
it("a vehicle never becomes a patient dose across a choice or an unfilled independently named medication",()=>{
 for(const s of ["Mix 1 sachet with 30 mL water or drink it daily","Mix 1 sachet with 30 mL water then give dopamine at noon","Drink 500 mL water at noon","Drink water 500 mL at noon"])readings(s,w=>{
  expect(importCanonicalCourse(w).stages.flatMap(st=>st.administrations).flatMap(a=>a.amounts??[])).toEqual([]);
  expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
 });
});
