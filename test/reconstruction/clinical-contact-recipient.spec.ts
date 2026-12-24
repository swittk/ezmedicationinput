import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",durationUnit:"d" as const,durationValue:2,timeZone:"UTC",eventClock:{NOON:"12:00"}};
function wires(s:string,locale?:string){const r=parseSig(s,{locale});return [r.meta.canonical.course!,r.fhir,r.fhirNext,toFhirR5Dosages(r.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
function check(s:string,run:(w:ReturnType<typeof wires>[number])=>void){for(const w of wires(s)){run(w);for(const l of ["en","th"])
 for(const cold of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))run(cold);}}
it.each([
 ["Call your doctor now.","call","doctor",true,false,0],
 ["Contact a physician.","contact","doctor",false,false,0],
 ["Contact your clinic.","contact","clinic",false,false,0],
 ["ถ้าเวียนศีรษะให้โทรติดต่อแพทย์ของคุณ.","call","doctor",false,true,0],
 ["Take 1 tablet at noon. If dizzy, call your doctor.","call","doctor",false,true,2]
] as const)("preserves the provider selected by the original communication head: %s",(s,verb,recipient,immediate,guarded,units)=>check(s,w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),comms=rows.flatMap(a=>a.syntax?.instructionGraph?.actions.filter(f=>f.predicate.semanticClass==="communicate").map(f=>({f,g:a.syntax!.instructionGraph!,a}))??[]);
 expect(comms).toHaveLength(1);const {f,g,a}=comms[0],arg=f.args.find(x=>x.role==="object");expect(f.predicate.lemma).toBe(verb);expect(arg?.conceptId).toBe(recipient);
 if(recipient==="doctor")expect(arg?.coding).toMatchObject({system:"http://snomed.info/sct",code:"158965000"});
 if(verb==="call")expect(f.predicate.codings?.some(c=>c.system==="http://snomed.info/sct"&&c.code==="420942008")).toBe(true);
 if(s.includes("your")||s.includes("ของคุณ")){expect(arg?.i18n?.en).toContain("your");expect(arg?.i18n?.th).toContain("ของคุณ");}
 expect(f.args.some(x=>x.role==="time")).toBe(immediate);expect(g.relations?.some(r=>r.kind==="if"&&r.toActionIndex===g.actions.indexOf(f)&&r.condition?.coding?.code==="404640003")??false).toBe(guarded);
 expect(a.amounts??[]).toEqual([]);expect(a.schedule).toBeUndefined();expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(units);
}));
it("does not turn physical contact, materials, or a missing recipient into a communication with a professional",()=>{
 for(const s of ["Call the spacer.","Contact lenses.","Call 3 tablets.","Contact the medicine.","Call your."]){
 const rows=importCanonicalCourse(parseSig(s).fhirNext).stages.flatMap(x=>x.administrations);
 expect(rows.some(a=>a.syntax?.instructionGraph?.actions.some(f=>f.predicate.semanticClass==="communicate"&&f.args.some(x=>x.conceptId==="doctor"||x.conceptId==="clinic")))).toBe(false);
 expect(rows.flatMap(a=>a.amounts??[])).toEqual([]);
 }});
it("preserves a physically independent call outside both branches of a guarded weekday choice",()=>check(
 "Take 1 tablet twice daily on Tuesdays or Thursdays. Hold the morning dose on Tuesday if dizzy. Call your doctor.",w=>{
 const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),drug=rows.filter(a=>a.amounts?.length),care=rows.filter(a=>a.syntax?.instructionGraph?.actions.some(f=>f.predicate.lemma==="call"));
 expect(drug.map(a=>a.schedule?.recurrence?.dayOfWeek?.[0])).toEqual(["tue","thu"]);expect(drug[0].conditionTarget?.excludedWeekdays).toEqual(["tue"]);expect(drug[1].conditionTarget).toBeUndefined();
 expect(care).toHaveLength(1);expect(care[0].choice).toBeUndefined();expect(care[0].schedule).toBeUndefined();
}));
