import {describe,expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,toFhirR5Dosages} from "../src";
const q={orderedAt:"2027-01-01T00:00:00Z",from:"2027-01-01T00:00:00Z",durationValue:7,durationUnit:"d" as const,timeZone:"UTC"};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)];
describe("selected action, not sentence order, owns each clinical argument",()=>{
  it.each([
    ["Clean wound and pat dry. Apply 1 g daily","wound"],
    ["Clean hands and dry then apply 1 g daily",undefined],
    ["Clean wound and dry then apply 1 g to right elbow daily","right elbow"]
  ] as const)("preserves the reachable treatment target and independent measured amount: %s",(source,target)=>{
    const original=parseSig(source);
    for(const p of [original,...(["en","th"] as const).map(locale=>parseSig(formatSig(original.fhirNext,"long",{locale,realizationMode:"normalized"}),{locale}))]){
      for(const wire of wires(p)){
        const rows=importCanonicalCourse(structuredClone(wire)).stages.flatMap(s=>s.administrations),measured=rows.filter(a=>a.amounts?.length);
        expect(measured).toHaveLength(1);expect(measured[0].amounts?.[0].quantity).toMatchObject({value:1,unit:"g"});
        if(target==="right elbow")expect(["right elbow","ข้อศอกขวา"]).toContain(measured[0].target?.text);
        else expect(measured[0].target?.text).toBe(target);
        expect(rows.flatMap(a=>a.syntax?.instructionGraph?.actions.map(f=>f.predicate.lemma)??[])).toEqual(["clean","dry"]);
        expect(calculateTotalUnits({...q,dosage:wire}).totalUnits).toBe(7);
      }
    }
  });
  it("does not take away or duplicate the independently prescribed medicine in either order",()=>{
    for(const s of ["Wash hands then take 1 tablet at noon","Take 1 tablet at noon then wash hands"])
      for(const v of wires(parseSig(s)))expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(7);
    for(const v of wires(parseSig("Clean wound and dry")))expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(0);
    for(const v of wires(parseSig("Wash hands. Take Zorbix at 18:00.")))expect(()=>calculateTotalUnits({...q,dosage:v})).toThrow();
  });
});
