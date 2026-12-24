import {parseSig,importCanonicalCourse,formatSig,toFhirR5Dosages,nextDueDoses,calculateTotalUnits} from "../src";
import {describe,it,expect} from "vitest";
import {recognize} from "../src/composition/registry";
import {tokenize} from "../src/parser";
import {ParserState} from "../src/parser-state";
import {completedUtterance} from "../src/composition/grammar/program/completion";
const e={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:6};
function actual(text:string, check:(d:Parameters<typeof nextDueDoses>[0])=>void){
 const p=parseSig(text);expect(p.meta.leftoverText).toBeFalsy();
 for(const input of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  const d=JSON.parse(JSON.stringify(input));check(d);
  for(const locale of ["en","th"] as const){
   const q=parseSig(formatSig(d,"long",{locale,realizationMode:"normalized"}),{locale});
   expect(q.meta.leftoverText).toBeFalsy();check(q.fhirNext);
  }
 }
}
describe("typed prepared product",()=>{
 it.each([
  ["Mix 1 sachet with 30 mL water and drink at noon",1,"sachet",30,2],
  ["Mix 2 sachets with 90 mL of water then drink immediately",2,"sachet",90,2],
  ["ผสมยา 1 ซองกับน้ำ 120 มิลลิลิตร แล้วดื่มทันที",1,"sachet",120,1]
 ] as const)("the product amount, measured vehicle and consuming action are distinct: %s",(text,value,unit,vehicle,supply)=>{
  actual(text,d=>{
   const rows=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);const a=rows.find(a=>a.amounts?.length)!;
   expect(a.amounts?.map(q=>[q.quantity.value,q.quantity.unit])).toEqual([[value,unit]]);
   const g=a.syntax!.instructionGraph!,owner=g.primaryOwnership!,bind=owner.dose!;
   expect(g.actions[owner.administrationActionIndex!].predicate.lemma).toBe("drink");
   const prep=g.actions[bind.actionIndex];expect(prep.args[bind.argumentIndex].quantity).toMatchObject({value,unit});
   expect(prep.args.find(x=>x.conceptId==="water")?.quantity).toMatchObject({value:vehicle,unit:"mL"});
   expect(calculateTotalUnits({...e,dosage:d}).totalUnits).toBe(supply);
  });
 });
 it.each(["ผสมยา 1 ซองกับน้ำ 120 มิลลิลิตร แล้วดื่มทันที","Mix the medication 1 sachet with 120 mL water then drink immediately","Mix 1 sachet of the medication with 120 mL water then drink immediately"])("one actual named Theme, one physical vehicle and one patient recipient: %s",s=>{
  actual(s,d=>{
   const row=importCanonicalCourse(d).stages.flatMap(v=>v.administrations).find(v=>v.amounts?.length)!;
   const graph=row.syntax!.instructionGraph!,owner=graph.primaryOwnership!,binding=owner.dose!;
   const prep=graph.actions[binding.actionIndex],theme=prep.args[binding.argumentIndex];
   expect(prep.args.filter(a=>a.role==="theme")).toEqual([theme]);
   expect(theme).toMatchObject({conceptId:"product",quantity:{value:1,unit:"sachet"}});
   expect(prep.args.find(a=>a.conceptId==="water")).toMatchObject({role:"substance",relation:"with",quantity:{value:120,unit:"mL"}});
   expect(graph.actions[owner.administrationActionIndex!].predicate.lemma).toBe("drink");
   expect(calculateTotalUnits({...e,dosage:d})).toMatchObject({totalUnits:1,unit:"sachet"});
  });
 });
 it.each(["Mix it 1 sachet then drink at noon","Mix medication 2 inches then drink at noon"])("a reference is not a stated ingredient and a generic medicine does not license a measured film length: %s",s=>{
  const p=parseSig(s);for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
   expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(r=>r.amounts??[])).toEqual([]);
   expect(nextDueDoses(w,e)).toEqual([]);
  }
 });
 it("each consumer keeps its own product, vehicle and time across more than one original pair",()=>{
  actual("Mix 1 sachet with 30 mL of water and drink at noon. Mix 2 sachets with 45 mL water and drink at 22:00",d=>{
    const a=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);
    expect(a.map(r=>[r.amounts?.[0].quantity.value,r.syntax?.instructionGraph?.actions[0].args.find(x=>x.conceptId==="water")?.quantity?.value])).toEqual([[1,30],[2,45]]);
    expect(calculateTotalUnits({...e,dosage:d}).totalUnits).toBe(6);
    expect(nextDueDoses(d,e).slice(0,4).map(x=>new Date(x).getUTCHours())).toEqual([12,22,12,22]);
  });
 });
 it("a measured second action supplies its own dose and does not consume the first amount",()=>{
  actual("Mix 1 sachet with 30 mL water and take 2 tablets at noon",d=>{
   expect(calculateTotalUnits({...e,dosage:d})).toMatchObject({totalUnits:4,unit:"tab"});
  });
 });
 it.each(["Mix 1 sachet with water or drink at noon","Measure 5 mL then do not take at noon",
   "Measure 5 mL then discard at noon","Measure 5 mL then drink water at noon",
   "Dissolve 5 tablets in water then rinse the wound then drink at noon"])("cannot establish consumption: %s",s=>{
    const d=parseSig(s).fhirNext;expect(nextDueDoses(d,e)).toHaveLength(0);
    expect(importCanonicalCourse(d).stages.flatMap(s=>s.administrations).flatMap(a=>a.amounts??[])).toEqual([]);
 });
 it.each(["left eye","left nostril"])("a measured portion already directed to %s cannot supply a new wound treatment",destination=>{
  actual("Pour 2 mL into "+destination+" and apply to the wound at noon",d=>{
   const rows=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);
   expect(rows.flatMap(r=>r.amounts??[])).toEqual([]);
   const pour=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="pour");
   expect(pour?.args).toEqual(expect.arrayContaining([expect.objectContaining({role:"destination"}),expect.objectContaining({quantity:expect.objectContaining({value:2,unit:"mL"})})]));
   expect(()=>calculateTotalUnits({...e,dosage:d})).toThrowError(expect.objectContaining({code:"missing-dose"}));
  });
  actual("Pour 2 mL into "+destination+" and apply 3 g to the wound at noon",d=>{
   const rows=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);
   expect(rows.flatMap(r=>r.amounts??[]).map(a=>[a.quantity.value,a.quantity.unit])).toEqual([[3,"g"]]);
   expect(calculateTotalUnits({...e,dosage:d})).toMatchObject({totalUnits:6,unit:"g"});
  });
 });
 it("independent pairs do not produce an all-products by all-consumers join",()=>{
   let prior=0;
   for(const n of [2,4,8,16]){
     const input=Array.from({length:n},(_,i)=>"Measure "+(i+1)+" mL then take at noon").join(". ");
     const tokens=tokenize(input),state=new ParserState(input,tokens);
     const r=recognize({state,tokens,limit:tokens.length});
     expect(r.best(completedUtterance)?.value.members.map(m=>m.administration?.quantity.value)).toEqual(Array.from({length:n},(_,i)=>i+1));
     if(prior)expect(r.metrics.binaryAttempts).toBeLessThan(3*prior);prior=r.metrics.binaryAttempts;
   }
 });
});
