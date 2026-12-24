import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",durationUnit:"d" as const,durationValue:7,timeZone:"UTC",frequencyDefaults:{byFrequency:{"freq:2/d":["07:15","19:45"]}}};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
function each(s:string,verify:(w:ReturnType<typeof wires>[number])=>void){for(const w of wires(s)){verify(w);for(const l of ["en","th"])for(const cold of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))verify(cold);}}
it.each([
 ["Hold the morning dose on Tuesday if dizzy and call your doctor.","tue",false],
 ["Hold the evening dose on Thursday if pulse <60 and call your doctor.","thu",false],
 ["If dizzy, hold the morning dose on Tuesday and call your doctor.","tue",true],
 ["If pulse <60, hold the evening dose on Thursday and contact the clinic.","thu",true]
] as const)("retains the clinical recipient and exact eligible day: %s",(tail,day,fronted)=>each("Take 1 tablet twice daily on Tuesdays or Thursdays. "+tail,w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),meds=rows.filter(m=>m.amounts?.length),comms=rows.flatMap(m=>(m.syntax?.instructionGraph?.actions??[]).map((f,i)=>({m,f,i}))).filter(x=>x.f.predicate.semanticClass==="communicate");
 expect(meds).toHaveLength(2);expect(comms).toHaveLength(1);const {m,f,i}=comms[0],g=m.syntax!.instructionGraph!;
 expect(f.args.some(a=>a.role==="object"&&a.conceptId===(tail.includes("clinic")?"clinic":"doctor"))).toBe(true);
 expect(g.relations?.some(r=>r.kind==="if"&&r.toActionIndex===i)??false).toBe(fronted);
 expect(m.choice?.branchId).toBe(fronted?meds.find(x=>x.schedule?.recurrence?.dayOfWeek?.[0]===day)!.choice!.branchId:undefined);
 for(const x of meds){const match=x.schedule?.recurrence?.dayOfWeek?.[0]===day;expect(x.conditionTarget?.excludedWeekdays).toEqual(match?[day]:undefined);
  for(const active of [true,false]){const result=calculateTotalUnits({...q,dosage:w,alternativeChoices:{[x.choice!.groupId]:x.choice!.branchId},evaluateCondition:c=>c.kind==="not"?!active:active});
    expect(result.totalUnits).toBe(match&&active?1:2);}
 }
}));
it("retains the same condition on two separately positive clinical actions, without creating a visit",()=>each("If dizzy, wash hands and contact your doctor.",w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),g=rows.flatMap(m=>m.syntax?.instructionGraph?[m.syntax.instructionGraph]:[]).find(g=>g.actions.length===2)!;
 expect(g.actions.map(a=>a.predicate.lemma)).toEqual(["wash","contact"]);expect(g.relations?.filter(r=>r.kind==="if").map(r=>r.toActionIndex)).toEqual([0,1]);expect(rows.flatMap(a=>a.amounts??[])).toEqual([]);
}));
it.each(["call your","take Zorbix","call 3 tablets"])("an overt %s cue cannot supply missing clinical meaning",tail=>{
 const w=wires("Take 1 tablet twice daily on Tuesdays or Thursdays. Hold the morning dose on Tuesday if dizzy and "+tail+".")[0],a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(a.some(x=>x.syntax?.instructionGraph?.actions.some(f=>f.args.some(v=>v.conceptId==="doctor"||v.conceptId==="clinic")))).toBe(false);
 // A recognized independent medication may survive an unresolved tail, but the tail cannot donate a dose or clock.
 for(const m of a)if(m.amounts?.length){expect(m.amounts.map(x=>x.quantity?.value)).toEqual([1]);
  expect(m.schedule?.recurrence?.timeOfDay?.length??0).toBe(0);if(m.choice)expect(["tue","thu"]).toContain(m.schedule?.recurrence?.dayOfWeek?.[0]);}
});