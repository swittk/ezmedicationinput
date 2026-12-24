import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
const from="2027-01-04T00:00:00Z",q={from,orderedAt:from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function wires(src:string,locale?:string){const p=parseSig(src,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
type Wire=ReturnType<typeof wires>[number];
function each(src:string,check:(v:Wire)=>void){for(const w of wires(src)){check(w);for(const locale of ["en","th"])for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(z);}}
const members=(w:Wire)=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
const reasons=(m:ReturnType<typeof members>[number])=>m.syntax?.additionalInstructions?.flatMap(i=>i.frames??[]).flatMap(f=>f.args)
 .filter(a=>a.role==="condition"&&a.relation==="for")??[];
it.each(["Take 1 tablet daily for pain.","Take 1 tablet for pain daily.","รับประทานครั้งละ 1 เม็ด ทุกวัน สำหรับปวด."])("keeps a scheduled treatment purpose, not an IF or PRN: %s",s=>each(s,w=>{
 const [m]=members(w);expect(reasons(m).map(x=>x.coding?.code)).toEqual(["22253000"]);
 expect(m.predicate).toBeUndefined();expect(m.asNeeded).not.toBe(true);
 expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:7,quantityKind:"scheduled"});
}));
it("retains the actual severity rather than replacing the purpose with its unqualified code",()=>each("Take 1 tablet for severe pain daily.",w=>{
 const args=reasons(members(w)[0]);expect(args).toHaveLength(1);expect(args[0].coding?.code).toBe("22253000");
 expect(args[0].components?.some(c=>c.role==="qualifier")).toBe(true);expect(calculateTotalUnits({...q,dosage:w}).quantityKind).toBe("scheduled");
}));
it("does not attach the weekly reason to the independent Now medicine",()=>each("Take 1 tablet now, take 2 tablets every morning weekly for pain.",w=>{
 const rows=members(w);expect(rows.flatMap(m=>m.amounts??[]).map(a=>a.quantity?.value)).toEqual([1,2]);
 expect(reasons(rows[0])).toEqual([]);expect(reasons(rows[1]).map(a=>a.coding?.code)).toEqual(["22253000"]);
 expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:3,quantityKind:"scheduled"});
}));
it("does not convert genuine PRN into a standing medicine",()=>each("Take 1 tablet daily as needed for pain.",w=>{
 const [m]=members(w);expect(reasons(m)).toEqual([]);expect(m.asNeeded).toBe(true);
 expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:7,quantityKind:"maximum"});
}));
it("an overt IF still requires the finding",()=>each("Take 1 tablet at noon if pain.",w=>{
 const [m]=members(w);expect(reasons(m)).toEqual([]);expect(m.predicate).toBeDefined();
 expect(calculateTotalUnits({...q,dosage:w,evaluateCondition:()=>false}).totalUnits).toBe(0);
}));
it("negative treatment reason stays on the signed Action, never the other tablet",()=>each("Do not take 3 tablets for pain. Take 1 tablet at noon.",w=>{
 const rows=members(w),warning=rows.flatMap(m=>m.syntax?.instructionGraph?.actions??[]).find(f=>f.polarity==="negate");
 expect(warning?.args.find(a=>a.role==="condition"&&a.relation==="for")?.coding?.code).toBe("22253000");
 expect(rows.flatMap(m=>m.amounts??[]).map(a=>a.quantity?.value)).toEqual([1]);expect(rows.filter(m=>m.amounts?.length).flatMap(reasons)).toEqual([]);
 expect(nextDueDoses(w,{...q,limit:1})[0]?.slice(11,16)).toBe("12:00");expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(7);
}));
