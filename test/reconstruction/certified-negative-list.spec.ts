import {expect,it} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,nextDueDoses,importCanonicalCourse,toFhirR5Dosages} from "../../src";
import {recognize,families} from "../../src/composition/registry";
import {checkBoundedGrammar} from "../../src/composition/bounded";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";
const anchor="2027-01-04T00:00:00Z",env={orderedAt:anchor,from:anchor,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:12,eventClock:{NOON:"12:00",HS:"22:00"}};
function chart(s:string){const tokens=tokenize(s);return recognize({state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]});}
function week(d:Parameters<typeof nextDueDoses>[0],hour:number){expect(nextDueDoses(d,env).map(Date.parse).filter(x=>x<Date.parse(anchor)+7*86400000)).toEqual(Array.from({length:7},(_,i)=>Date.parse(anchor)+i*86400000+hour*3600000));}
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
it("shares the selected negative operator only with its actual bare original OR daughter; independent administrations keep their owners",()=>{
 for(const s of ["Do not crush or chew. Take 1 tablet at noon.","Take 1 tablet at noon. Do not crush or chew."]){
  const p=chart(s).best(completedUtterance)!.value;const w=p.members.find(m=>m.synsem.valence.instructionCoordinations?.length)!;
  const [crush,chew]=w.synsem.valence.instructionActions!,[edge]=w.synsem.valence.instructionCoordinations!;
  expect([edge.left,edge.right]).toEqual([crush,chew]);expect(edge.left).toBe(crush);expect(edge.right).toBe(chew);
  expect(chew.polaritySource).toBe("shared");expect(edge.coordination).toBe("disjunction");
  const raw=parseSig(s);
  for(const z of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(raw.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale}))]){
    for(const dosage of wires(z)){const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
     const actions=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate");
     expect(actions.map(a=>a.predicate?.lemma)).toEqual(["crush","chew"]);expect(calculateTotalUnits({...env,dosage}).totalUnits).toBe(7);
     week(dosage,12);}
  }
 }
 for(const s of ["Crush or chew.","Do not crush or take 2 tablets at noon.","Do not crush or if dizzy take 2 tablets.","Do not crush or chew 2 tablets at bedtime."]){
  const p=chart(s).best(completedUtterance)?.value;expect(p?.members.some(m=>m.synsem.valence.instructionActions?.some(a=>a.polaritySource==="shared"))).toBeFalsy();}
});
it("keeps one IF on every repeated original prohibition, not on the nightly capsule; structural work follows list size",()=>{
 const coeff:number[]=[];
 for(const n of [2,4,8,16,32]){
  const list=Array.from({length:n},(_,i)=>i%2?"do not chew":"do not crush").join(", ");
  const text="If dizzy, "+list+". Take 1 capsule at bedtime.";const p=chart(text);coeff.push(p.metrics.binaryAttempts);
  const prog=p.best(completedUtterance)!.value;const guard=prog.members.find(m=>m.synsem.cont.scopedAdministrations?.length)!.synsem.cont.scopedAdministrations![0].condition!;
  expect(guard.targetRanges).toHaveLength(n);expect(new Set(guard.frames).size).toBe(n);
  if(n>16)continue;
  const raw=parseSig(text);
  for(const z of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(raw.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale}))]){
    for(const dosage of wires(z)){const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
     const neg=rows.flatMap(r=>{const g=r.syntax?.instructionGraph;return g?.actions.filter((a,i)=>a.polarity==="negate"&&g.relations?.some(e=>e.kind==="if"&&e.toActionIndex===i))??[];});
     expect(neg.map(a=>a.predicate?.lemma),text).toEqual(Array.from({length:n},(_,i)=>i%2?"chew":"crush"));
     expect(rows.find(r=>r.amounts?.some(a=>a.quantity.value===1))?.predicate).toBeUndefined();
     expect(calculateTotalUnits({...env,dosage}).totalUnits).toBe(7);week(dosage,22);}
  }
 }
 for(let i=1;i<coeff.length;i++)expect(coeff[i]).toBeLessThan(2.4*coeff[i-1]);
 const g=checkBoundedGrammar({lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)});
 expect(g.supported).toBe(true);console.log("negative list joins N2/4/8/16/32",coeff,g.rows.filter(r=>r.id.startsWith("directive-scope.negative-list") && r.pairFactor).map(r=>[r.id,r.pairFactor]));
});

it("only an actual unfilled signed head lends polarity across AND to a bare action, never to an independently measured or guarded one",()=>{
 for(const s of ["Do not crush and chew. Take 1 tablet at noon.","Take 1 tablet at noon. Do not crush and chew."]){
  const p=chart(s).best(completedUtterance)!.value,m=p.members.find(r=>r.synsem.valence.instructionCoordinations?.length)!;
  const [left,right]=m.synsem.valence.instructionActions!,edge=m.synsem.valence.instructionCoordinations![0];
  expect(edge.left).toBe(left);expect(edge.right).toBe(right);expect(edge.coordination).toBe("conjunction");expect(right.polaritySource).toBe("shared");
  const raw=parseSig(s);
  for(const z of [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(raw.meta.canonical.course!,"long",{locale,realizationMode:"normalized"}),{locale}))])
   for(const dosage of wires(z)){const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate").map(a=>a.predicate?.lemma)).toEqual(["crush","chew"]);
    expect(calculateTotalUnits({...env,dosage}).totalUnits).toBe(7);week(dosage,12);}
 }
 for(const s of ["Do not take 2 tablets and chew.","Do not crush and take 2 tablets at noon.","Do not crush and if dizzy take 2 tablets.",
  "Do not wash both eyes and chew.","Do not crush at noon and chew.","Do not crush, chew."]){
   const p=chart(s).best(completedUtterance)?.value;expect(p?.members.some(m=>m.synsem.valence.instructionActions?.some(a=>a.polaritySource==="shared")),s).toBeFalsy();}
});
