import {expect,it} from "vitest";
import {AdviceArgumentRole as R,parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,type ParseOptions} from "../../src";
const q={from:"2027-01-04",orderedAt:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
function check(text:string,o:ParseOptions,exercise:(w:ReturnType<typeof wires>[number])=>void){
 const p=parseSig(text,o),seen=new Set<string>();expect(p.meta.leftoverText).toBeFalsy();
 for(const w of wires(p)){exercise(w);for(const locale of ["en","th"]){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),key=locale+label;if(seen.has(key))continue;seen.add(key);
  const reopen=parseSig(label,{...o,locale});expect(reopen.meta.leftoverText,label).toBeFalsy();for(const copy of wires(reopen))exercise(copy);
 }}
}
it.each([
 ["Measure 5 mL with a syringe then take by mouth BID","syringe","with",5,"mL",20],
 ["Measure 5 mL without a syringe then take by mouth BID","syringe","without",5,"mL",20],
 ["Measure 2.5 mL with oral syringe then take 2 tablets by mouth twice daily","oral-syringe","with",2,"tab",8],
 ["ตวง 5 มล. ด้วยไซริงค์ แล้วกิน 2 มล. ทางปาก วันละ 2 ครั้ง","syringe","with",2,"mL",8],
 ["ตวง 5 มิลลิลิตรด้วยไซริงค์ แล้วกิน 2 มิลลิลิตรทางปากวันละ 2 ครั้ง","syringe","with",2,"mL",8],
 ["Measure 2 mL with an applicator then take by mouth at noon","applicator","with",2,"mL",4]
] as const)("keeps the governed implement separate from the patient: %s",(text,id,rel,qty,unit,supply)=>{
 check(text,{},w=>{
  const a=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),m=a.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma==="measure")!;
  expect(m.args.filter(x=>x.conceptId===id)).toHaveLength(1);
  expect(m.args.find(x=>x.conceptId===id)).toMatchObject({role:R.Object,relation:rel});
  expect(m.args.find(x=>x.role===R.Amount)?.quantity).toMatchObject({unit:"mL",value:id==="applicator"?2:id==="oral-syringe"?2.5:5});
  expect(a.flatMap(r=>r.amounts?.map(x=>[x.quantity.value,x.quantity.unit])??[])).toEqual([[qty,unit]]);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(supply);
 });
});
it("preserves caller-coded roles on the original governed preparation operand",()=>{
 for(const role of [R.Object,R.Material,R.Theme]){
  const options={instructionConceptMap:{prax:{role,code:"instrument",display:"Prax",i18n:{th:"แพรกซ์"},localeAliases:{th:["แพรกซ์"]}}}};
  check("Measure 5 mL with prax then take 2 tablets at noon",options,w=>{
   const a=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),m=a.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma==="measure")!;
   expect(m.args.find(x=>x.relation==="with")).toMatchObject({role,coding:{code:"instrument"}});expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(4);
  });
 }
});
it("doesn't promote the measuring device, drinking water or a procedure into a medication",()=>{
 for(const text of ["Measure 2 mL with an oral syringe","Measure 2 mL with a syringe then drink water at noon","Measure 2 mL without syringe then chew the zorbix"]){
  const p=parseSig(text);expect(p.meta.leftoverText).toBeFalsy();expect(p.fhir.flatMap(r=>r.doseAndRate??[])).toHaveLength(0);
 }
 const p=parseSig("Measure 5 mL with a syringe then take 2 tablets at noon",{instructionConceptMap:{syringe:{role:R.Time,code:"temporal-override"}}});
 expect(p.meta.canonical.course!.stages.flatMap(s=>s.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(f=>f.args.some(a=>a.conceptId==="syringe"))).toBe(false);
});


it("keeps a genuine independent instruction after a unit-final period",()=>{
 check("รับประทาน 1 มล. ตวง 5 มิลลิลิตรด้วยไซริงค์ แล้วกิน 2 เม็ด วันละ 2 ครั้ง",{locale:"th"},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.flatMap(a=>a.amounts?.map(q=>[q.quantity.value,q.quantity.unit])??[])).toEqual([[1,"mL"],[2,"tab"]]);
  expect(rows.find(a=>a.amounts?.[0].quantity.value===1)?.schedule?.recurrence?.frequency).toBeUndefined();
  expect(rows.find(a=>a.amounts?.[0].quantity.value===2)?.schedule?.recurrence?.frequency).toBe(2);
 });
});
