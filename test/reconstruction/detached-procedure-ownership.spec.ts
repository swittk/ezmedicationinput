import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
const options={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
function reopened(s:string){const raw=wires(s),labels=new Map<string,string>();for(const w of raw)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);return [...raw,...Array.from(labels,([t,l])=>wires(t,l)).flat()];}
it.each(["5 ml tid, shake well before use, discard after 14 days","5 ml tid, wash hands before use, discard remainder"])("retains the two detachable actions without assigning them to the liquid's schedule: %s",text=>{
 const shake=text.includes("shake");
 for(const w of reopened(text)){
  const rows=importCanonicalCourse(w).stages.flatMap(p=>p.administrations),frames=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
  const med=rows.filter(r=>r.amounts?.length);expect(med).toHaveLength(1);expect(med[0].amounts?.[0].quantity).toMatchObject({value:5,unit:"mL"});
  expect(calculateTotalUnits({...options,dosage:w}).totalUnits).toBe(30);
  const first=frames.find(a=>a.predicate.lemma===(shake?"shake":"wash")),last=frames.find(a=>a.predicate.lemma==="discard");
  expect(first?.args.some(x=>x.role==="activity"&&x.relation==="before"&&x.conceptId==="use")).toBe(true);
  expect(first?.args.some(x=>shake?x.conceptId==="thoroughly":x.coding?.code==="85562004")).toBe(true);
  expect(last?.args.some(x=>shake?x.role==="duration"&&x.relation==="after"&&x.quantity?.value===14:x.role==="object"&&x.text==="remainder")).toBe(true);
  expect(rows.some(r=>r.syntax?.instructionGraph?.relations?.some(e=>e.kind==="then"))).toBe(false);
 }
});
it("allows three positively proved care instructions alone without a medication",()=>{
 for(const w of reopened("Wash hands before use, shake well before use, discard after 14 days")){
  const rows=importCanonicalCourse(w).stages.flatMap(p=>p.administrations);
  expect(rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).map(a=>a.predicate.lemma)).toEqual(["wash","shake","discard"]);
  expect(rows.some(r=>r.amounts?.length)).toBe(false);expect(calculateTotalUnits({...options,dosage:w}).totalUnits).toBe(0);
 }
});
it.each(["hold for 2 days","not if dizzy","shake well before use, xyz"])("never turns unresolved or potentially controlling text into harmless detachable care: %s",tail=>{
 const text="5 mL TID, "+tail;
 for(const w of reopened(text)){
  expect(importCanonicalCourse(w).stages.flatMap(p=>p.administrations).flatMap(a=>a.amounts??[])[0]?.quantity.value).toBe(5);
  expect(()=>calculateTotalUnits({...options,dosage:w})).toThrow();
 }
});
