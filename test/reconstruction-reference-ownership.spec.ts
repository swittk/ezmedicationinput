import {describe,it,expect} from "vitest";
import {parseSig,importCanonicalCourse,toFhirR5Dosages,formatSig,calculateTotalUnits,evaluateMedicationCondition} from "../src";
import type {MedicationCondition} from "../src/types";
const epoch="2027-01-04T00:00:00Z";
const when={from:epoch,orderedAt:epoch,timeZone:"UTC",eventClock:{NOON:"12:00"}};
function views(source:string) {
  const parsed=parseSig(source), result=[];
  for(const locale of ["raw","en","th"] as const) {
    const p=locale==="raw"?parsed:parseSig(formatSig(parsed.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale});
    for(const out of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)])
      result.push({locale,dosage:JSON.parse(JSON.stringify(out))});
  }
  return result;
}
describe("registered guarded medication references",()=>{
  it.each([
    "If dizzy, do not take 1 tablet. Take 1 tablet at noon.",
    "Take 1 tablet at noon. If dizzy, do not take 1 tablet.",
    "If dizzy, withhold the dose. Take 1 tablet at noon.",
    "Take 1 tablet at noon. If dizzy, withhold the dose."
  ])("binds the actual unique administration and obeys the patient's condition in %s",source=>{
    for(const {locale,dosage} of views(source)) {
      const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
      expect(rows.flatMap(r=>r.amounts??[]).map(a=>a.quantity)).toEqual([expect.objectContaining({value:1,unit:"tab"})]);
      const pred=rows.find(r=>r.amounts?.length)!.predicate!;
      expect(pred).toMatchObject({kind:"not",condition:{kind:"state",finding:{code:"404640003"}}});
      if(pred.kind!=="not"||pred.condition.kind!=="state")throw Error("missing clinical finding");
      const name=pred.condition.name;
      for(const state of [false,true]) {
        const evaluateCondition=(q:MedicationCondition)=>evaluateMedicationCondition(q,{[name]:state});
        expect(calculateTotalUnits({...when,dosage,evaluateCondition,durationValue:2,durationUnit:"d"}).totalUnits).toBe(state?0:2);
      }
      const graphs=rows.flatMap(r=>r.syntax?.instructionGraph?[r.syntax.instructionGraph]:[]);
      for(const g of graphs) for(const [index,a] of g.actions.entries()){
        if(a.predicate.lemma!=="withhold-administration"&&a.polarity!=="negate")continue;
        // Never emit a detached unconditional Withhold as a second command.
        expect(g.relations?.some(e=>e.kind==="if"&&e.toActionIndex===index&&e.targetBindingComplete)).toBe(true);
      }
      if(locale==="raw")expect(graphs.flatMap(g=>g.actions).length).toBe(1);
    }
  });
  it("uses the unique typed candidate across three constituents or leaves two indistinguishable targets unbound",()=>{
    for(const amount of [1,2]){
      const s="Take 1 tablet at noon. If dizzy, do not take 1 tablet. Take "+amount+" tablets at 08:00.";
      for(const {dosage} of views(s)){
        const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
        expect(rows.map(a=>a.amounts![0].quantity.value)).toEqual([1,amount]);
        expect(rows.map(a=>a.predicate?.kind)).toEqual([amount===2?"not":undefined,undefined]);
      }
    }
  });
  it("retains an unallocated original reference and excludes a retained physical object, even with a medication nearby",()=>{
    for(const original of ["If dizzy, hold the bottle. Take 1 tablet at noon.","If dizzy, hold breath. Take 1 tablet at noon.",
        "If dizzy, do not take 2 tablets. Take 1 tablet at noon.","If dizzy, withhold the dose."]) {
      const rows=parseSig(original).meta.canonical.course!.stages.flatMap(s=>s.administrations);
      expect(rows.every(r=>!r.predicate)).toBe(true);
      const relations=rows.flatMap(r=>r.syntax?.instructionGraph?.relations??[]);
      expect(relations.some(e=>e.kind==="if")).toBe(true);
      expect(relations.every(e=>!e.targetBindingComplete)).toBe(true);
    }
    const separated=parseSig("If dizzy, withhold the dose. Wash face. Take 1 tablet at noon.").meta.canonical.course!;
    const a=separated.stages.flatMap(s=>s.administrations);
    expect(a.filter(x=>x.amounts?.length).map(x=>x.predicate?.kind)).toEqual(["not"]);
    expect(a.some(x=>!x.amounts?.length && x.method?.coding?.some(c=>c.code==="785900008") &&
      x.target?.coding?.some(c=>c.code==="89545001"))).toBe(true);
  });
  it("requires the same original administration operation, not an equal number alone",()=>{
    for(const source of ["If dizzy, do not inject 1 mL. Drink 1 mL at noon.","Drink 1 mL at noon. If dizzy, do not inject 1 mL."]){
      const rows=parseSig(source).meta.canonical.course!.stages.flatMap(s=>s.administrations);
      expect(rows.flatMap(r=>r.amounts??[]).map(a=>a.quantity.value)).toEqual([1]);
      expect(rows.every(r=>!r.predicate)).toBe(true);
    }
  });
});
