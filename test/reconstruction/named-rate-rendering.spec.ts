import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const wires=(s:string,locale?:string)=>{const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));};
it.each(["dopamine","epinephrine"])("keeps the actual %s operand and the current rate exactly once across fresh EN/TH and all carriers",drug=>{
 for(const w of wires("Infuse "+drug+" at 5 mcg/kg/min IV"))for(const locale of ["en","th"]){
  const l=formatSig(w,"long",{locale,realizationMode:"normalized"});expect(l.match(/5 (?:mcg|ug)\/kg\/min/g)).toHaveLength(1);
  for(const v of wires(l,locale)){const m=importCanonicalCourse(v).stages[0].administrations[0];expect(m.amounts![0]).toMatchObject({rate:{value:5,unit:"ug/kg/min"}});expect(m.amounts![0].quantity).toBeUndefined();expect(m.method?.coding?.[0].code).toBe("764794000");expect(m.route?.coding?.[0].code).toBe("47625008");
  expect(m.syntax?.instructionGraph?.actions[0].args.some(a=>a.role==="theme"&&a.text===drug)).toBe(true);}
 }
});
it("does not replay an edited rate or consume independent pump advice to suppress the old label",()=>{
 const p=parseSig("Infuse dopamine at 5 mcg/kg/min IV");const r5=structuredClone(p.fhir),r6=structuredClone(p.fhirNext);
 r5[0].doseAndRate![0].rateQuantity!.value=7;r6.step![0].component![0].doseAndRate![0].rateQuantity!.value=7;
 for(const w of [r5,r6])for(const locale of ["en","th"]){const l=formatSig(w,"long",{locale,realizationMode:"normalized"});expect(l).toContain("dopamine");expect(l).toContain("7 ug/kg/min");expect(l).not.toMatch(/5 (?:mcg|ug)\/kg\/min/);}
 const note="Blue pump only";r5[0].patientInstruction=note;
 expect(formatSig(r5,"long",{locale:"en",realizationMode:"normalized"})).toContain(note);
});
