import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDosesDetailed} from "../../src";
import type {CanonicalInstructionCondition,CanonicalPrnReasonExpr} from "../../src/types";
const order="2027-01-04T00:00:00Z",q={from:order,orderedAt:order,timeZone:"UTC",durationUnit:"d" as const,durationValue:1};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
function leaf(x:CanonicalInstructionCondition):unknown{return "role" in x ? x.coding?.code??x.text : [x.operator,...x.operands.map(leaf)];}
function reason(x:CanonicalPrnReasonExpr){return x.conjunction ? [x.conjunction.operator,...x.conjunction.operands.map(leaf)] : x.coding?.code??x.text;}
it.each([
 ["Zorbix",["Zorbix"]],
 ["pain and Zorbix",[["all","22253000","Zorbix"]]],
 ["pain or Zorbix",["22253000","Zorbix"]],
 ["Zorbix and fever or Koryl",[["all","Zorbix","386661006"],"Koryl"]],
 ["Zorbix and Koryl",[["all","Zorbix","Koryl"]]]
])("an explicitly patient-driven prescription retains the authored nominal and every AND/OR branch: %s",(wording,expected)=>{
 const p=parseSig("Take 1 tablet every 6 hours as needed for "+wording+". Take 2 tablets at bedtime.");
 for(const w of wires(p))for(const locale of ["en","th"] as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});expect(label).toContain("Zorbix");
  for(const x of [w,...wires(parseSig(label,{locale}))]){
   const rows=importCanonicalCourse(x).stages.flatMap(s=>s.administrations);
   const prn=rows.find(a=>a.asNeeded),night=rows.find(a=>a.amounts?.some(z=>z.quantity?.value===2))!;
   expect(prn?.amounts[0]?.quantity?.value).toBe(1);expect(prn?.predicate).toBeUndefined();
   expect(prn?.schedule?.recurrence).toMatchObject({period:6,periodUnit:"h"});
   expect(prn?.syntax?.prn?.reasons?.map(reason)).toEqual(expected);
   expect(night.asNeeded).not.toBe(true);expect(night.schedule?.recurrence?.anchors).toContain("HS");
   expect(calculateTotalUnits({...q,dosage:x})).toMatchObject({totalUnits:6,quantityKind:"maximum"});
  }
 }
});
it("the same words do not assert a finding, a prescription, or an executable signed dose",()=>{
 for(const clause of ["Take 1 tablet at noon if Zorbix.","Take 1 tablet at noon when Zorbix.","Take 1 tablet at noon for Zorbix.","Take 1 tablet at noon if pain and Zorbix."]){
   for(const x of wires(parseSig(clause))){
    const items=importCanonicalCourse(x).stages.flatMap(s=>s.administrations);
    expect(items.some(a=>a.asNeeded)).toBe(false);expect(nextDueDosesDetailed(x,{...q,limit:1,evaluateCondition:()=>true})).toEqual([]);
   }
 }
 for(const local of ["Wash face as needed for Zorbix.","Do not take 1 tablet every 6 hours as needed for Zorbix."]){
   for(const x of wires(parseSig(local+" Take 2 tablets at bedtime."))){
    const next=nextDueDosesDetailed(x,{...q,limit:2});
    expect(next.map(d=>d.administration.amounts[0]?.quantity?.value)).toEqual([2,2]);
    expect(next.map(d=>d.time.slice(11,16))).toEqual(["22:00","22:00"]);
    expect(calculateTotalUnits({...q,dosage:x})).toMatchObject({totalUnits:2,quantityKind:"scheduled"});
   }
 }
});
