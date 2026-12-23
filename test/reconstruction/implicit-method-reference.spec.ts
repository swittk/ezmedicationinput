import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,toFhirR5Dosages} from "../../src";
import {families,recognize} from "../../src/composition/registry";
import {checkBoundedGrammar} from "../../src/composition/bounded";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
const epoch="2027-01-04T00:00:00Z",o={from:epoch,orderedAt:epoch,timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
it("restricts only a true immediate antecedent of the same original medication Method, preserving independent relatives on both normalized languages",()=>{
 for(const source of ["Take 1 tablet at 08:00. Take 2 tablets at 20:00. Do not take if dizzy.",
  "Take 1 tablet at 08:00. Take 2 tablets at 20:00. If dizzy, do not take."]){
  const run=(w:any)=>{const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),guarded=m.find(d=>d.amounts?.[0].quantity.value===2)!;
   expect(guarded?.predicate).toMatchObject({kind:"not",condition:{kind:"state",finding:{code:"404640003"}}});
   expect(m.find(d=>d.amounts?.[0].quantity.value===1)?.predicate).toBeUndefined();
   for(const allowed of [false,true])expect(calculateTotalUnits({...o,dosage:w,evaluateCondition:()=>allowed}).totalUnits).toBe(allowed?6:2);
  };
  for(const w of wires(parseSig(source))){run(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),q=parseSig(label,{locale});expect(q.meta.leftoverText,label).toBeFalsy();for(const z of wires(q))run(z);}}
 }
});
it("refuses a different administration method, a physical procedure, explicit other amount and missing antecedent",()=>{
 for(const source of ["Apply 2 g at 20:00. Do not take if dizzy.","Take 2 tablets at noon. Do not instill if dizzy.","Take 2 tablets at noon. Do not crush if dizzy.",
  "Take 2 tablets at noon. Do not take 1 tablet if dizzy.","Do not take if dizzy."]){
   const members=importCanonicalCourse(parseSig(source).fhirNext).stages.flatMap(s=>s.administrations);
   expect(members.some(m=>m.amounts?.length&&m.predicate),source).toBe(false);
 }
});
it("admits the measured and signed Method through original scalar equality, with bounded growth under repeated distinct pairs",()=>{
 const cert=checkBoundedGrammar({lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)});
 const binding=cert.rows.find(r=>r.id==="directive-reference.same-licensed-method")!;
 expect(cert.supported).toBe(true);expect(binding.issues).toEqual([]);expect(Number.isFinite(Number(binding.pairFactor))).toBe(true);
 let moves=0,delta=0;
 for(const n of [2,4,8,16,32]){
  const s=Array.from({length:n},(_,i)=>"Take "+(i+1)+" tablets at 08:00. Do not take if dizzy").join(". ")+".";
  const tokens=tokenize(s,{}),c=recognize({state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]}),m=c.best(completedUtterance)!.value.members;
  expect(m.map(a=>[a.administration?.quantity.value,a.synsem.cont.clinicalAdjunct?.condition?.kind])).toEqual(Array.from({length:n},(_,i)=>[i+1,"not"]));
  const next=c.metrics.binaryAttempts-moves;if(n>=8)expect(next).toBeLessThanOrEqual(2*delta);moves=c.metrics.binaryAttempts;delta=next;
 }
});
