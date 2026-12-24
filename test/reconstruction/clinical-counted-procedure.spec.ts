import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,toFhirR5Dosages,formatSig,calculateTotalUnits,nextDueDoses} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:16,durationValue:4,durationUnit:"d" as const};
function wires(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});expect(p.meta.leftoverText,s).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function check(s:string,verify:(w:any)=>void){for(const w of wires(s)){verify(w);for(const locale of ["en","th"] as const)for(const v of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))verify(v);}}
it.each(["daily PRN at bedtime","PRN daily at bedtime","daily at bedtime PRN"])("preserves only the original dispensed tablet; a counted lab procedure keeps its own time and need: %s",tail=>check("Take 1 tablet now, repeat 2 blood tests "+tail,w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(st=>st.administrations),counts=rows.flatMap(r=>r.amounts??[]);
 expect(counts.map(x=>[x.quantity.value,x.quantity.unit])).toEqual([[1,"tab"]]);
 expect(rows.filter(r=>r.amounts?.length).every(r=>!r.asNeeded)).toBe(true);
 const care=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="repeat")!;
 expect(care.args).toEqual(expect.arrayContaining([expect.objectContaining({role:"object",normalized:"blood tests",quantity:{value:2}}),expect.objectContaining({role:"time",normalized:"HS"}),expect.objectContaining({role:"manner",asNeeded:true})]));
 expect(care.args.some(a=>a.role==="time"&&a.coding?.code==="QD")).toBe(true);
 expect(nextDueDoses(w,q)).toEqual(["2027-01-04T00:00:00+00:00"]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(1);
}));
it("keeps a local need on a plain care action and leaves its neighboring regimen mandatory",()=>check("Use 1 mL daily then wash hands at bedtime as needed",w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
 const wash=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="wash")!;
 expect(wash.args).toEqual(expect.arrayContaining([expect.objectContaining({role:"manner",asNeeded:true}),expect.objectContaining({role:"time",normalized:"HS"})]));
 expect(rows.filter(r=>r.amounts?.length).every(r=>!r.asNeeded)).toBe(true);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(4);
}));
it("makes a truly nonmedicinal counted procedure executable as no drug, including without a preceding prescription",()=>check("Repeat two measurements at noon",w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(st=>st.administrations),a=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="repeat")!;
 expect(a.args.some(x=>x.role==="object"&&x.quantity?.value===2&&x.normalized==="measurements")).toBe(true);
 expect(nextDueDoses(w,q)).toEqual([]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(0);
}));
it.each(["tablets","capsules"])("never interprets a real measured %s follow-up as a lab count",unit=>check("Take 1 tablet now, repeat 2 "+unit+" daily at bedtime PRN",w=>{
 const frames=importCanonicalCourse(w).stages.flatMap(st=>st.administrations).flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
 expect(frames.some(f=>f.args.some(a=>a.role==="amount"&&a.quantity?.value===2))).toBe(true);
 expect(nextDueDoses(w,q)).toEqual(["2027-01-04T00:00:00+00:00"]);expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
}));
it("preserves the genuine measured mandatory opposite",()=>check("Take 1 tablet now, repeat 2 tablets after 6 hours",w=>{
 expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(3);expect(nextDueDoses(w,q)).toEqual(["2027-01-04T00:00:00+00:00","2027-01-04T06:00:00+00:00"]);
}));
it.each(["blood","coagulation","retinal imaging"])("described nonmedication head and selected measured opposite: %s",qualifier=>check(
 "Take 1 tablet now, repeat 2 "+qualifier+" tests every 6 hours",w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const object=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="repeat")?.args.find(x=>x.role==="object");
  expect(object).toMatchObject({normalized:qualifier+" tests",quantity:{value:2},coding:{code:"diagnostic-test"}});
  expect(object?.components?.map(x=>[x.role,x.text])).toEqual([["qualifier",qualifier],["head","tests"]]);
  expect(rows.flatMap(r=>r.amounts??[]).map(a=>[a.quantity.value,a.quantity.unit])).toEqual([[1,"tab"]]);
  expect(nextDueDoses(w,q)).toEqual(["2027-01-04T00:00:00+00:00"]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(1);
}));
