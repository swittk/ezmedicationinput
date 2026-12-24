import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
const from="2027-01-04T00:00:00Z",q={from,orderedAt:from,timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
type Wire=ReturnType<typeof wires>[number];
const members=(w:Wire)=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
const until=(m:ReturnType<typeof members>[number])=>(m.syntax?.additionalInstructions??[]).flatMap(i=>i.frames??[]).flatMap(f=>f.args).filter(a=>a.relation==="until"&&a.role==="result");
function cold(s:string,check:(w:Wire)=>void){for(const w of wires(s)){check(w);for(const locale of ["en","th"])for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(z);}}
it.each([["Take 1 tablet at noon until itching resolves.","418363000"],["Until the rash resolves, take 1 tablet at noon.","271807003"],["รับประทาน 1 เม็ด ตอนเที่ยง จนกว่าลมพิษจะหาย.","126485001"]])("keeps the true outcome of its selected tablet without manufacturing a calendar day or PRN: %s",(s,code)=>cold(s,w=>{
 const m=members(w)[0],a=until(m);expect(a).toHaveLength(1);expect(a[0].components?.find(c=>c.role==="head")?.coding?.code).toBe(code);
 expect(m.additionalInstructions?.some(n=>n.coding?.some(c=>c.code===code))).not.toBe(true);
 expect(m.predicate).toBeUndefined();expect(m.asNeeded).not.toBe(true);expect(importCanonicalCourse(w).stages[0].end).toBeUndefined();
 expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:2,quantityKind:"scheduled"});expect(nextDueDoses(w,{...q,limit:1})[0]?.slice(11,16)).toBe("12:00");
}));
it("never borrows a general symptom-improvement code to denote a particular finding or different change",()=>{
 for(const [s,code] of [["symptoms improve","1287353006"],["symptoms worsen",undefined],["itching improves",undefined]] as const)cold("Take 1 tablet daily until "+s+".",w=>{
  const m=members(w)[0];expect(until(m)).toHaveLength(1);expect(m.additionalInstructions?.flatMap(n=>n.coding??[]).map(c=>c.code)).toEqual(code?[code]:[]);
 });
});
it("retains outcome advice only on the first of two truly independent prescriptions",()=>cold("Take 1 tablet at noon until hives resolve. Take 2 capsules at 20:00.",w=>{
 const m=members(w);expect(m.flatMap(a=>a.amounts??[]).map(a=>a.quantity?.value)).toEqual([1,2]);expect(until(m[0])).toHaveLength(1);expect(until(m[1])).toHaveLength(0);
 expect(nextDueDoses(w,{...q,limit:2}).map(t=>t.slice(11,16))).toEqual(["12:00","20:00"]);
}));
it("keeps an outcome on Rinse without donating a deadline to the separately executable noon tablet",()=>cold("Rinse mouth until hives resolve. Take 1 tablet at noon.",w=>{
 const m=members(w),result=m.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="rinse_mouth")?.args.find(a=>a.relation==="until");
 expect(result?.components?.find(c=>c.role==="head")?.coding?.code).toBe("126485001");
 expect(m.flatMap(a=>a.amounts??[]).map(a=>a.quantity?.value)).toEqual([1]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2);
}));
it("does not supply an unknown time or invent an independent medication from the patient's outcome",()=>{
 const w=wires("Take 1 tablet until hives resolve.")[0];expect(members(w)[0].amounts?.[0]?.quantity?.value).toBe(1);
 expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
 for(const v of wires("Until hives resolve."))expect(members(v).flatMap(a=>a.amounts??[])).toEqual([]);
});
