import {expect,it} from "vitest";
import {AdviceArgumentRole as R,calculateTotalUnits,nextDueDosesDetailed,formatSig,importCanonicalCourse,parseSig,toFhirR5Dosages,type ParseOptions} from "../../src";
const opts={from:"2027-01-04",orderedAt:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>structuredClone(x));}
function check(text:string,o:ParseOptions,checkWire:(w:ReturnType<typeof wires>[number])=>void){
 const p=parseSig(text,o);expect(p.meta.leftoverText).toBeFalsy();const seen=new Set<string>();
 for(const w of wires(p)){checkWire(w);for(const locale of ["en","th"]){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),key=locale+label;if(seen.has(key))continue;seen.add(key);
  const fresh=parseSig(label,{...o,locale});expect(fresh.meta.leftoverText,label).toBeFalsy();for(const copy of wires(fresh))checkWire(copy);
 }}
}
it.each([
 ["Mix with a small amount of water; apply 1 g at bedtime.","mix","g",1,2],
 ["ผสมด้วยน้ำเล็กน้อย แล้วทา 1 กรัมก่อนนอน","mix","g",1,2],
 ["Mix 1 sachet with a little water then drink at noon","mix","sachet",1,2],
 ["Mix 1 sachet with a little water then take 2 tablets at noon","mix","tab",2,4],
 ["Rinse mouth with a little water at noon","rinse","",0,0],
 ["Drink a little water at noon","drink","",0,0]
] as const)("keeps a nonnumeric amount on the original substance and not on the patient: %s",(s,head,unit,qty,total)=>{
 check(s,{},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const water=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(x=>x.predicate.lemma===head)?.args.find(a=>a.conceptId==="water");
  expect(water?.role).toBe(R.Substance);expect(water?.quantity).toBeUndefined();
  expect(water?.components?.map(c=>[c.role,c.coding?.code])).toEqual([["head","11713004"],["amount","769398002"]]);
  expect(rows.flatMap(r=>r.amounts?.map(a=>[a.quantity.unit,a.quantity.value])??[])).toEqual(unit?[[unit,qty]]:[]);
  expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(total);
 });
});
it("a coded local amount can qualify its substance but never supplies a physical magnitude",()=>{
 const o:ParseOptions={instructionConceptMap:{splash:{role:R.Amount,code:"clinic-splash",display:"splash",i18n:{th:"ปริมาณนิดเดียว"},localeAliases:{th:["ปริมาณนิดเดียว"]}}}};
 check("Mix with splash of water; apply 1 g at bedtime.",o,w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),water=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(x=>x.predicate.lemma==="mix")!.args.find(a=>a.conceptId==="water");
  expect(water?.components?.find(c=>c.role==="amount")?.coding?.code).toBe("clinic-splash");expect(water?.quantity).toBeUndefined();
  expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(2);
 });
 const notAmount=parseSig("Mix with splash of water; apply 1 g at bedtime.",{instructionConceptMap:{splash:{role:R.Manner,code:"clinic-manner"}}});
 expect(importCanonicalCourse(notAmount.fhir).stages.flatMap(s=>s.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(f=>f.args.some(a=>a.components?.some(c=>c.role==="amount"&&c.coding?.code==="clinic-manner")))).toBe(false);
});
it("a numeral that describes a preparation vehicle stays on that actual water, not the dispensed sachet",()=>{
 check("Mix 1 sachet with 30 mL of water then drink at noon",{},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const f=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(x=>x.predicate.lemma==="mix")!;
  expect(f.args.find(a=>a.conceptId==="water")).toMatchObject({role:R.Substance,relation:"with",quantity:{value:30,unit:"mL"}});
  expect(rows.flatMap(r=>r.amounts??[]).map(q=>[q.quantity?.value,q.quantity?.unit])).toEqual([[1,"sachet"]]);
  expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(2);
 });
});

it("keeps the excluded described substance on its true medication and the independent breakfast dose on its own schedule",()=>{
 check("Take 1 tablet without black coffee daily. Take 2 tablets at breakfast daily.",{},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),med=rows.filter(a=>a.amounts?.length);
  expect(med.map(a=>a.amounts![0].quantity?.value)).toEqual([1,2]);
  expect(med[0].additionalInstructions?.map(n=>n.text)).toEqual([expect.stringMatching(/(?:without|โดยไม่).*black coffee/i)]);
  expect(med[1].additionalInstructions?.length??0).toBe(0);
  expect(med.every(r=>!r.predicate&&r.asNeeded!==true)).toBe(true);
  expect(nextDueDosesDetailed(w,{...opts,limit:2}).map(v=>[v.time.slice(11,16),v.administration.amounts?.[0].quantity?.value])).toEqual([["08:00",2],["09:00",1]]);
  expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(6);
 });
});
