import {expect,it} from "vitest";
import {calculateTotalUnits,evaluateMedicationCondition,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const start="2027-01-04T00:00:00Z",env={orderedAt:start,from:start,timeZone:"UTC",limit:7,durationValue:7,durationUnit:"d" as const};
const detach=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(detach);}
function paths(text:string,check:(w:ReturnType<typeof wires>[number])=>void){
 const p=parseSig(text);expect(p.meta.leftoverText).toBeFalsy();for(const w of wires(p)){check(w);
  for(const locale of ["en","th"] as const){const own=formatSig(w,"long",{locale,realizationMode:"normalized"}),cold=parseSig(own,{locale});expect(cold.meta.leftoverText,own).toBeFalsy();
   for(const rebuilt of wires(cold))check(rebuilt);}}
}
const rows=(w:ReturnType<typeof wires>[number])=>importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
const numeric=(w:ReturnType<typeof wires>[number])=>rows(w).filter(m=>m.amounts?.length);
function instruction(w:ReturnType<typeof wires>[number]){
 const repeat=rows(w).flatMap(m=>m.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.semanticClass==="repeat");
 expect(repeat).toBeDefined();expect(repeat!.args.some(a=>a.coding?.code==="Q6H"||a.normalized==="recurrence-interval"&&a.quantity?.value===6)).toBe(true);
 expect(repeat!.args.some(a=>a.authoredPhrase&&a.quantity?.value===2&&!a.quantity.unit)).toBe(true);
 expect(numeric(w).some(m=>m.schedule?.recurrence?.period===6&&m.schedule?.recurrence?.periodUnit==="h")).toBe(false);
}
it.each(["Take 1 tablet as needed for pain","Mix 1 sachet then drink as needed for pain","ผสม1 ซอง จากนั้นดื่มเมื่อปวด"])("keeps the original PRN operand and its local authored follow-up: %s",text=>{
 paths(text+"; then repeat every 6 hours for 2 doses.",w=>{instruction(w);const m=numeric(w);expect(m).toHaveLength(1);
  expect(m[0].amounts[0].quantity.value).toBe(1);expect(m[0].asNeeded).toBeTruthy();expect(nextDueDoses(w,env)).toEqual([]);
  expect(()=>calculateTotalUnits({...env,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));});});
it("keeps a real selected conditional medication without turning its subsequent imperative into an unconditional regimen",()=>{
 paths("If dizzy, take 2 tablets at noon then repeat every 6 hours for 2 doses.",w=>{instruction(w);
  for(const present of [true,false]){const q={...env,evaluateCondition:(x:Parameters<typeof evaluateMedicationCondition>[0])=>evaluateMedicationCondition(x,{dizzy:present,dizziness:present,"เวียนศีรษะ":present})};
   expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(present?14:0);expect(nextDueDoses(w,q).every(t=>t.slice(11,16)==="12:00")).toBe(true);}
 });});
it("retains both alternatives and their individual dose/time; no branch is silently selected to satisfy a later unqualified Repeat",()=>{
 paths("(Take 2 tablets at noon or take 3 tablets at bedtime) then repeat every 6 hours for 2 doses.",w=>{instruction(w);const m=numeric(w);
  expect(m.map(x=>x.amounts[0].quantity.value)).toEqual([2,3]);
  expect(()=>nextDueDoses(w,env)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  for(const x of m){const c=x.choice!,hour=x.amounts[0].quantity.value===2?"12:00":"22:00",q={...env,alternativeChoices:{[c.groupId]:c.branchId}};
   expect(nextDueDoses(w,q).map(t=>t.slice(11,16))).toEqual(Array(7).fill(hour));}
 });});
it("does not reach backward through a signed prescription to an earlier noon tablet",()=>{
 paths("Take 1 tablet at noon. Do not take 3 tablets at 08:00 then repeat every 6 hours for 2 doses.",w=>{instruction(w);
  expect(numeric(w).map(m=>m.amounts[0].quantity.value)).toEqual([1]);expect(nextDueDoses(w,env).map(t=>t.slice(11,16))).toEqual(Array(7).fill("12:00"));
  // The separate unbound follow-up leaves requested TOTAL supply unresolved.
  expect(()=>calculateTotalUnits({...env,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));});
});
