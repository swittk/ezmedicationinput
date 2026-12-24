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

it.each(["8 pm use","evening use"])("the qualified %s is a purpose, not a visit or a diagnosis",surface=>each("Take 1 tablet as needed for "+surface+", 2 tablets daily.",w=>{
 const [optional,standing]=members(w);expect([optional,standing].map(a=>a.amounts?.[0].quantity.value)).toEqual([1,2]);
 const arg=optional.syntax?.additionalInstructions?.flatMap(i=>i.frames??[]).flatMap(f=>f.args).find(a=>a.relation==="for");
 expect(arg).toMatchObject({role:"activity",conceptId:"use"});expect(arg?.components?.map(c=>c.role)).toEqual(["head","qualifier"]);
 expect(optional.predicate).toBeUndefined();expect(optional.asNeeded).toBe(true);expect(standing.asNeeded).not.toBe(true);
 expect(optional.schedule?.recurrence?.clocks??[]).toEqual([]);expect(standing.syntax?.additionalInstructions??[]).toEqual([]);
 expect(nextDueDoses(w,{...q,limit:2}).map(x=>x.slice(11,16))).toEqual(["09:00","09:00"]);
}));
it("prefers an explicitly declared indication over incidental interpretation of the same words as a purpose",()=>{
 const text="evening use", source="Take 1 tablet as needed for "+text+".";
 const parsed=parseSig(source,{prnReasonMap:{[text]:{text,coding:{system:"urn:test",code:"P1"}}}});
 expect(parsed.meta.canonical.clauses[0].prn?.reason?.coding?.code).toBe("P1");
 expect(nextDueDoses(parsed.fhir,q)).toEqual([]);
});
it("the negative Action retains its own Monday and qualified use; only the independent 2 tablets are due",()=>each("Do not take 1 tablet for 8 pm use on Monday. Take 2 tablets at noon.",w=>{
 const rows=members(w),negative=rows.flatMap(m=>m.syntax?.instructionGraph?.actions??[]).find(f=>f.polarity==="negate");
 expect(negative?.args.some(a=>a.role==="activity"&&a.relation==="for"&&a.conceptId==="use")).toBe(true);
 expect(negative?.args.some(a=>a.role==="time")).toBe(true);expect(rows.flatMap(m=>m.amounts??[]).map(a=>a.quantity.value)).toEqual([2]);
 expect(nextDueDoses(w,{...q,limit:2}).map(x=>x.slice(11,16))).toEqual(["12:00","12:00"]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(14);
}));

it.each(["external","oral","hospital"])("keeps the true product qualification %s only without making a new route, time or dose",modifier=>each("Take 1 tablet for "+modifier+" use only. Take 2 tablets at noon.",w=>{
 const [initial,next]=members(w),args=initial.syntax?.additionalInstructions?.flatMap(i=>i.frames??[]).flatMap(f=>f.args);
 expect(args?.find(a=>a.role==="activity"&&a.conceptId==="use"&&a.relation==="for")?.components?.map(c=>c.role)).toEqual(["head","qualifier","qualifier"]);
 expect([initial,next].map(m=>m.amounts?.[0].quantity.value)).toEqual([1,2]);expect(initial.asNeeded).not.toBe(true);
 expect(nextDueDoses(w,{...q,limit:2}).map(x=>x.slice(11,16))).toEqual(["12:00","12:00"]);
}));
it("a positioned dose noun selected as purpose does not publish a visit or become a second direct medication Object",()=>each("Take 1 tablet as needed for the morning dose. Take 2 tablets at noon.",w=>{
 const [optional,scheduled]=members(w),argumentsOwned=optional.syntax?.additionalInstructions?.flatMap(i=>i.frames??[]).flatMap(f=>f.args);
 expect(optional.asNeeded).toBe(true);expect(optional.predicate).toBeUndefined();expect(optional.amounts?.[0].quantity.value).toBe(1);
 expect(argumentsOwned?.some(a=>a.role==="object"&&a.relation==="for"&&a.conceptId==="medication-dose")).toBe(true);
 expect(scheduled.amounts?.[0].quantity.value).toBe(2);expect(nextDueDoses(w,{...q,limit:2}).map(x=>x.slice(11,16))).toEqual(["12:00","12:00"]);
}));
it("only-if governs the original patient condition, not the noun before it",()=>each("Take 1 tablet at noon for oral use only if dizzy.",w=>{
 const [m]=members(w),arg=m.syntax?.additionalInstructions?.flatMap(i=>i.frames??[]).flatMap(f=>f.args).find(a=>a.relation==="for");
 expect(arg?.components?.length).toBe(2);expect(m.predicate).toMatchObject({kind:"state",finding:{code:"404640003"}});
 expect(calculateTotalUnits({...q,dosage:w,evaluateCondition:()=>false}).totalUnits).toBe(0);
 expect(calculateTotalUnits({...q,dosage:w,evaluateCondition:()=>true}).totalUnits).toBe(7);
}));
it("the modifier cannot change an unrelated registered event or supply a prescription to a bare heading",()=>{
 for(const s of ["oral use only","Take 1 tablet for oral dialysis only."]){
  const raw=parseSig(s);for(const w of [raw.fhir,raw.fhirNext])expect(members(w).flatMap(m=>m.syntax?.additionalInstructions??[]).flatMap(i=>i.frames??[]).flatMap(f=>f.args).some(a=>a.conceptId==="use"&&a.relation==="for")).toBe(false);
 }
});
