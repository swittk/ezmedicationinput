import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses,AdviceArgumentRole as R,type ParseOptions} from "../../src";
const days={from:"2027-01-04",orderedAt:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:10};
function wires(s:string,o?:ParseOptions){const p=parseSig(s,o);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
function cold(s:string,o?:ParseOptions){const raw=wires(s,o),labels=new Map<string,string>();for(const w of raw)for(const locale of ["en","th"])
 labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);return [...raw,...Array.from(labels,([s,locale])=>wires(s,{...o,locale})).flat()];}
const rows=(w:ReturnType<typeof wires>[number])=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
it.each([
 ["Drink 5 mL solution BID","solution","mL",5,20],["Drink solution 5 mL twice daily","solution","mL",5,20],
 ["Drink 2 mg of syrup at noon","syrup","mg",2,4],["Instill 1 drop of solution twice daily","solution","drop",1,4],
 ["ดื่มสารละลาย 5 มิลลิลิตร ตอนเที่ยง","solution","mL",5,10],["Drink the solution at noon 5 mL","solution","mL",5,10]
] as const)("preserves the stated drug and its actual measure, not an assumed volume: %s",(raw,form,unit,value,total)=>{
 for(const w of cold(raw)){const a=rows(w).filter(a=>a.amounts?.length);expect(a).toHaveLength(1);expect(a[0].amounts![0].quantity).toMatchObject({unit,value});
 expect(a[0].syntax?.instructionGraph?.actions.some(f=>f.args.some(n=>n.role===R.Material&&n.conceptId===form))).toBe(true);
 expect(calculateTotalUnits({...days,dosage:w})).toMatchObject({totalUnits:total,unit});}
});
it("keeps the previous independent tablet when the later prescription names a liquid product",()=>{
 for(const w of cold("Take 1 tablet. Drink 5 mL solution BID for 3 days")){
  expect(rows(w).filter(a=>a.amounts?.length).map(a=>a.amounts![0].quantity)).toMatchObject([{value:1,unit:"tab"},{value:5,unit:"mL"}]);
  const second=rows(w).find(a=>a.amounts?.[0]?.quantity?.unit==="mL")!;expect(second.schedule?.recurrence?.frequency).toBe(2);
 }
});
it("a quantified water companion stays on the actual head, distinct from the prescribed amount",()=>{
 for(const w of cold("Drink 5 mL syrup with 30 mL water at noon")){
  const meds=rows(w).filter(a=>a.amounts?.length);expect(meds).toHaveLength(1);const a=meds[0];expect(a.amounts![0].quantity).toMatchObject({value:5,unit:"mL"});
  expect(a.syntax?.instructionGraph?.actions.some(f=>f.predicate.lemma==="drink"&&f.args.some(n=>n.conceptId==="syrup")&&f.args.some(n=>n.conceptId==="water"&&n.relation==="with"&&n.quantity?.value===30))).toBe(true);
  expect(calculateTotalUnits({...days,dosage:w})).toMatchObject({totalUnits:10,unit:"mL"});
 }
});
it.each(["Take 1 tablet with 15 mL water at noon","รับประทานครั้งละ 1 เม็ด ตอนเที่ยง. รับประทาน พร้อม น้ำ 15 มิลลิลิตร."])("a measured companion cannot create a second medication after normalization: %s",raw=>{
 for(const w of cold(raw)){const all=rows(w),d=all.filter(a=>a.amounts?.length);
 const takeFrames=all.flatMap(a=>[...(a.syntax?.instructionGraph?.actions??[]),...(a.syntax?.additionalInstructions??[]).flatMap(i=>i.frames??[])]).filter(f=>f.predicate.lemma==="take");
 expect(takeFrames.some(f=>f.args.some(n=>n.role===R.Substance&&n.relation==="with"&&n.conceptId==="water"&&n.quantity?.value===15&&n.quantity.unit==="mL"))).toBe(true);
expect(d).toHaveLength(1);expect(d[0].amounts![0].quantity).toMatchObject({value:1,unit:"tab"});
 expect(calculateTotalUnits({...days,dosage:w})).toMatchObject({totalUnits:2,unit:"tab"});expect(nextDueDoses(w,{...days,limit:2})).toEqual(["2027-01-04T12:00:00+00:00","2027-01-05T12:00:00+00:00"]);}
});
it("a discrete tablet cannot quantify a diet item; the independently authored tablet still counts",()=>{
 for(const w of cold("Take with water 1 tablet twice daily"))expect(calculateTotalUnits({...days,dosage:w})).toMatchObject({totalUnits:4,unit:"tab"});
});
it.each(["Drink 1 tablet of solution twice daily","Drink the syrup 1 tablet twice daily","Drink your syrup 1 tablet twice daily","Apply 1 cm of solution","Drink 5 mL water twice daily","Drink the solution at noon","Mix 1 sachet then drink the syrup at noon","Do not drink 5 mL of syrup at noon"])("no positively selected drug amount from incompatible form, dietary fluid, reference, independent preparation or warning: %s",raw=>{
 for(const w of cold(raw))expect(rows(w).some(a=>a.amounts?.length)).toBe(false);
});
it("respects a configured dietary substance instead of supplying a medicinal form by spelling",()=>{
 const o:ParseOptions={instructionConceptMap:{syrup:{code:"ward-diet",role:R.Substance,display:"syrup",dietaryMaterial:true}}};
 for(const w of wires("Drink 5 mL syrup twice daily",o)){expect(rows(w).some(a=>a.amounts?.length)).toBe(false);expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(0);}
});
