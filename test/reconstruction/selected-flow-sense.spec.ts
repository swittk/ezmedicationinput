import {expect,it} from "vitest";
import {AdviceArgumentRole as Role,calculateTotalUnits,formatSig,getMedicationInstructionAction,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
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
  if(named)expect(args?.some(a=>a.role==="theme"&&a.conceptId==="clinical-fluid")).toBe(true);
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

it.each(["Run a test at 125 mL/h. Take 2 tablets at noon.","Take 2 tablets at noon. Run the test at 125 mL/h."])(
 "preserves the operating setting only on the identified procedure and keeps the independent noon dose: %s",raw=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.flatMap(a=>a.amounts??[]).map(n=>[n.quantity?.value,n.rate])).toEqual([[2,undefined]]);
  const operation=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).find(h=>h.predicate.lemma==="perform");
  expect(operation?.args.some(q=>q.role==="object"&&q.conceptId==="diagnostic-test")).toBe(true);
  expect(operation?.args.some(q=>q.role==="manner"&&q.text.includes("125")&&q.text.includes("mL/h"))).toBe(true);
  expect(nextDueDosesDetailed(w,q).map(d=>[d.time,d.administration.amounts?.[0]?.quantity?.value]))
   .toEqual([["2027-01-04T12:00:00+00:00",2],["2027-01-05T12:00:00+00:00",2]]);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(4);
 };
 for(const w of wires(raw)){check(w);for(const locale of ["en","th"]as const)
  for(const cold of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(cold);}
});
it("uses positive registered object and product rights rather than a forbidden word or an inferred named medication",()=>{
 const sample=(raw:string,options?:Parameters<typeof parseSig>[1])=>importCanonicalCourse(parseSig(raw,options).fhirNext).stages.flatMap(s=>s.administrations);
 const agent=sample("Run a test at 125 mL/h.",{instructionConceptMap:{test:{code:"clinic-test-agent",display:"test",role:Role.Theme}}});
 expect(agent.flatMap(a=>a.amounts??[])[0]?.rate).toMatchObject({value:125,unit:"mL/h"});
 expect(agent.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(h=>h.args.some(a=>a.role==="theme"&&a.conceptId==="clinic-test-agent"))).toBe(true);
 const cal=sample("Run a device calibration at 125 mL/h.",{instructionConceptMap:{"device calibration":{code:"clinic-calibration",display:"device calibration",role:Role.Object,operationalObject:true}}});
 expect(cal.flatMap(a=>a.amounts??[])).toHaveLength(0);
 expect(cal.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(h=>h.predicate.lemma==="perform"&&h.args.some(a=>a.conceptId==="clinic-calibration"))).toBe(true);
 for(const s of ["Run a device calibration at 125 mL/h.","Run an unregistered preparation at 125 mL/h.","Drink fluids 5 mL.","Drink 5 mL of fluids."])
  expect(sample(s).flatMap(a=>a.amounts??[]),s).toHaveLength(0);
 const infusion=sample("Infuse dopamine at 5 mcg/kg/min IV.");expect(infusion.flatMap(a=>a.amounts??[])[0]?.rate?.value).toBe(5);
 expect(infusion.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(h=>h.args.some(a=>a.role==="theme"&&a.text==="dopamine"))).toBe(true);
});
