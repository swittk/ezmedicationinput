import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,getMedicationInstructionAction,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
function wires(text:string,locale?:string){
 const p=parseSig(text,{locale});
 return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));
}
it.each([
 ["Run IV fluids 125 ml/hr continuously.",true,true],["Infuse 125 mL/h continuously.",false,false],["Run 125 mL/h continuously.",false,false]
] as const)("accepts only the actual governed flow and retains the selected manner in all carrier/label paths: %s",(s,named,route)=>{
 for(const raw of wires(s))for(const w of [raw,...["en","th"].flatMap(locale=>wires(formatSig(raw,"long",{locale,realizationMode:"normalized"}),locale))]){
  const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(a=>a.amounts?.some(x=>x.rate))!;
  expect(m.method?.coding?.[0]?.code).toBe("764794000");
  if(route)expect(m.route?.coding?.[0]?.code).toBe("47625008");
  expect(m.amounts?.[0]).toMatchObject({rate:{value:125,unit:"mL/h"}});
  expect(m.amounts?.[0].quantity).toBeUndefined();expect(m.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
  const args=m.syntax?.instructionGraph?.actions.find(a=>a.predicate.lemma==="infuse")?.args;
  if(named)expect(args?.some(a=>a.role==="theme"&&a.text==="fluids")).toBe(true);
  expect(args?.some(a=>a.role==="manner"&&a.conceptId==="continuous-administration")).toBe(true);
  expect(nextDueDosesDetailed(w,q)).toEqual([]);
  expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"infusion-duration-required"}));
 }
});
it("does not consume independent noon dose or invent a measured order for other uses of Run",()=>{
 for(const raw of wires("Run IV fluids 125 mL/h continuously. Take 2 tablets at noon."))for(const w of [raw,...["en","th"].flatMap(locale=>wires(formatSig(raw,"long",{locale,realizationMode:"normalized"}),locale))]){
  expect(nextDueDosesDetailed(w,q).map(d=>[d.time,d.administration.amounts?.[0]?.quantity?.value])).toEqual([["2027-01-04T12:00:00+00:00",2],["2027-01-05T12:00:00+00:00",2]]);
  expect(()=>calculateTotalUnits({...q,dosage:w})).toThrow();
 }
 for(const t of ["Run a test","Run a test at 125 mL/h","Run 1 tablet daily","Run IV fluids","Do not run IV fluids 125 mL/h","IV fluids 125 mL/h"]){
  for(const w of wires(t))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(a=>a.amounts??[])).toEqual([]);
 }
 const wash=getMedicationInstructionAction("wash")!;
 const custom=parseSig("Run IV fluids 125 ml/hr continuously",{instructionActionMap:{run:{...wash,aliases:["run"]}}});
 expect(custom.fhir.flatMap(x=>x.doseAndRate??[])).toEqual([]);
});
