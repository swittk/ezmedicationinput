import {describe,it,expect} from "vitest";
import {parseSig,importCanonicalCourse,formatSig,calculateTotalUnits,nextDueDoses,evaluateMedicationCondition,toFhirR5Dosages} from "../../src";
import type {MedicationCondition} from "../../src/types";
import {checkBoundedGrammar} from "../../src/composition/bounded";
import {families} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {recognize} from "../../src/composition/registry";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
const epoch="2027-01-04T00:00:00Z",opts={from:epoch,orderedAt:epoch,timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
describe("an overt dose reference belongs to one original selected beneficiary",()=>{
it.each([
 ["Take 1 tablet at 08:00 or (Take 2 tablets at 20:00; skip this dose if dizzy).",true,false],
 ["(Take 2 tablets at 20:00. If dizzy, hold the dose) or take 1 tablet at 08:00.",true,false],
 ["Take 2 tablets at 20:00; withhold the dose unless dizzy.",false,true],
 ["รับประทานครั้งละ 2 เม็ด เวลา 20:00; งดยามื้อนี้ถ้าเวียนหัว",false,false],
 ["Take 1 tablet at 08:00. Take 2 tablets at 20:00; skip this dose if dizzy.",false,false],
] as const)("preserves selected visits and conditional amounts across own labels for %s",(source,choice,positive)=>{
 function check(w:any,label:string) {
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const target=a.find(m=>m.amounts?.[0].quantity.value===2)!;
  expect(target?.schedule?.recurrence?.clocks,label).toEqual(["20:00:00"]);
  expect(target.predicate?.kind,label).toBe(positive?"state":"not");
  const other=a.find(m=>m.amounts?.[0].quantity.value===1);
  expect(other?.predicate,label).toBeUndefined();
  if(choice){expect(other?.choice?.groupId,label).toBeTruthy();expect(other!.choice!.groupId).toEqual(target.choice!.groupId);expect(other!.choice!.branchId).not.toEqual(target.choice!.branchId);}
  for(const present of [false,true]){
   const evaluateCondition=(c:MedicationCondition)=>evaluateMedicationCondition(c,{dizzy:present,dizziness:present,"เวียนหัว":present,"เวียนศีรษะ":present});
   for(const selected of choice?[target,other!]:[target]){
    const env={...opts,evaluateCondition,alternativeChoices:selected.choice?{[selected.choice.groupId]:selected.choice.branchId}:undefined};
    const eligible=present===positive;
    const quantity=selected===other?2:(eligible?4:0)+(!choice&&other?2:0);
    expect(calculateTotalUnits({...env,dosage:w}).totalUnits,label).toBe(quantity);
    if(selected===other)expect(nextDueDoses(w,{...env,limit:2}).map(x=>x.slice(11,16)),label).toEqual(["08:00","08:00"]);
   }
  }
 }
 for(const w of wires(parseSig(source))){check(w,source);for(const locale of ["en","th"] as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),q=parseSig(label,{locale});
  expect(q.meta.leftoverText,label).toBeFalsy();for(const c of wires(q))check(c,label);
 }}
});
it("does not assign a quantified, foreign or physical Object, a negated skip, or an unallocated group to one selected dose",()=>{
 for(const source of ["Take 2 tablets at noon; hold your breath if dizzy.","Take 2 tablets at noon; avoid coffee if dizzy.","Take 2 tablets at noon; skip another dose if dizzy.","Take 2 tablets at noon; skip the 1 tablet dose if dizzy.","Take 2 tablets at noon; do not skip this dose if dizzy.","(Take 1 tablet at noon or take 2 tablets at 20:00); skip this dose if dizzy.","Take 1 tablet or (Take 2 tablets at 20:00); skip this dose if dizzy."]){
  const a=importCanonicalCourse(parseSig(source).fhirNext).stages.flatMap(s=>s.administrations);
  expect(a.some(m=>m.amounts?.length&&m.predicate),source).toBe(false);
 }
});
it("only joins the finite original target and a true adjacent singular antecedent",()=>{
 const g=checkBoundedGrammar({lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)});
 expect(g.supported).toBe(true);
 for(const id of ["directive-reference.original-dose-object","directive-reference.adjacent-antecedent","directive-reference.bind-selected-dose"]){const row=g.rows.find(r=>r.id===id)!;expect(row.issues).toEqual([]);expect(Number.isFinite(Number(row.pairFactor))).toBe(true);}
 let prev=0;
 for(const n of [2,4,8,16,32,64]){const text=Array.from({length:n},(_,i)=>"(take "+(i+1)+" tablets at 08:00; skip this dose if dizzy)").join(" or ")+".",tokens=tokenize(text,{});
 const chart=recognize({state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]}),m=chart.best(completedUtterance)!.value.members;
 expect(m.map(x=>x.administration?.quantity.value)).toEqual(Array.from({length:n},(_,i)=>i+1));
 if(prev)expect(chart.metrics.binaryAttempts-prev).toBeLessThanOrEqual(12*n);prev=chart.metrics.binaryAttempts;}
});});
