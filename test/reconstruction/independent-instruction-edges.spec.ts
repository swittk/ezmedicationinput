import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses,evaluateMedicationCondition} from "../../src";
const start="2027-01-04T00:00:00Z",args={orderedAt:start,from:start,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:7};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
const warning="Do not drive, drink alcohol or operate machinery";
it.each([
 {s:warning+" if dizzy, and wash hands. Take 1 tablet at noon.",n:3,guard:["drive","drink","operate"],care:"wash",dose:1},
 {s:"Take 1 tablet at noon. "+warning+", and call clinic if rash develops.",n:3,guard:["call"],care:"call",dose:1},
 {s:"If dizzy, do not drive, then wash hands.",n:1,guard:["drive"],care:"wash",dose:0,then:["drive","wash"]},
 {s:"Wash hands then do not drive if dizzy.",n:1,guard:["drive"],care:"wash",dose:0,then:["wash","drive"]},
 {s:warning+" if dizzy, then wash hands.",n:3,guard:["drive","drink","operate"],care:"wash",dose:0,then:["operate","wash"]},
 {s:warning+", and take 1 tablet at noon.",n:3,guard:[],care:"",dose:1},
])("keeps signed scope, independently authored care and an overt subsequent relation: $s",fixture=>{
 for(const raw of wires(fixture.s))for(const src of [raw,...(["en","th"] as const).flatMap(l=>wires(formatSig(raw,"long",{locale:l,realizationMode:"normalized"}),l))]){
  const c=importCanonicalCourse(src),rs=c.stages.flatMap(s=>s.administrations),gs=rs.flatMap(r=>r.syntax?.instructionGraph?[r.syntax.instructionGraph]:[]);
  const negatives=gs.flatMap(g=>g.actions.filter(a=>a.polarity==="negate").map(a=>a.predicate.lemma));
  expect(negatives).toEqual(fixture.n===1?["drive"]:["drive","drink","operate"]);
  const guards=gs.flatMap(g=>g.relations?.filter(r=>r.kind==="if").map(r=>g.actions[r.toActionIndex!].predicate.lemma)??[]);
  expect(guards).toEqual(fixture.guard);
  if(fixture.care==="call")expect(gs.flatMap(g=>g.actions).some(a=>a.predicate.lemma==="call"&&!a.polarity&&a.args.some(n=>n.coding?.code==="clinic"))).toBe(true);
  // A standalone Wash may use its coded Method and target or a joined
  // positive instruction frame. Neither representation is an administration.
  if(fixture.care==="wash")expect(gs.flatMap(g=>g.actions).some(a=>a.predicate.lemma==="wash"&&!a.polarity&&a.args.some(n=>n.coding?.code==="85562004"))||
    rs.some(r=>r.method?.coding?.some(d=>d.code==="785900008")&&r.target?.coding?.some(d=>d.code==="85562004")&&!r.amounts?.length)).toBe(true);
  if(fixture.then)expect(gs.flatMap(g=>g.relations?.filter(r=>r.kind==="then").map(r=>[g.actions[r.fromActionIndex!].predicate.lemma,g.actions[r.toActionIndex!].predicate.lemma])??[])).toEqual([fixture.then]);
  expect(rs.flatMap(r=>r.amounts?.map(a=>a.quantity.value)??[])).toEqual(fixture.dose?[1]:[]);
  expect(calculateTotalUnits({...args,dosage:src}).totalUnits).toBe(fixture.dose?7:0);
  expect(nextDueDoses(src,args).map(x=>x.substring(11,16))).toEqual(Array(fixture.dose?7:0).fill("12:00"));
 }
});
it("does not default an unmarked second verb to an independent positive instruction",()=>{
 const ambiguous=parseSig("Do not rinse and wash hands.");const rows=ambiguous.meta.canonical.course!.stages.flatMap(s=>s.administrations);
 expect(rows.some(r=>r.method?.coding?.some(x=>x.code==="785900008")&&!r.syntax?.instructionGraph)).toBe(false);
 expect(nextDueDoses(ambiguous.fhir,args)).toEqual([]);
 const signed=parseSig("Do not drive and drink alcohol.");expect(signed.meta.canonical.course!.stages.flatMap(s=>s.administrations).flatMap(r=>r.syntax?.instructionGraph?.actions??[]).map(a=>[a.predicate.lemma,a.polarity])).toEqual([["drive","negate"],["drink","negate"]]);
});

it.each([";","."])("distinguishes the explicit second guarded administration after %s AND",p=>{
 const input="Take 1 tablet now"+p+" and only if glucose > 180 take 2 tablets at noon.";
 for(const w of wires(input))for(const src of [w,...["en","th"].flatMap(l=>wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))]){
  const meds=importCanonicalCourse(src).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(meds.map(m=>m.amounts![0].quantity.value)).toEqual([1,2]);
  expect(meds[0].predicate).toBeUndefined();expect(meds[1].predicate).toBeDefined();
  expect(evaluateMedicationCondition(meds[1].predicate!,{glucose:180})).toBe(false);
  expect(evaluateMedicationCondition(meds[1].predicate!,{glucose:181})).toBe(true);
  for(const glucose of [180,181]){
   const policy={...args,durationValue:2,evaluateCondition:(q:NonNullable<typeof meds[1]["predicate"]>)=>evaluateMedicationCondition(q,{glucose})};
   expect(calculateTotalUnits({...policy,dosage:src}).totalUnits).toBe(glucose===180?1:5);
   expect(nextDueDoses(src,policy).filter(t=>t.slice(0,10)<"2027-01-06"&&t.includes("T12:00:00"))).toHaveLength(glucose===180?0:2);
  }
 }
});

it.each([
 ["Do not use 1 drop in the right eye every morning on Wednesday, call the clinic if dizzy.","if","call"],
 ["Do not use 1 drop in the right eye every morning on Wednesday, call the clinic unless dizzy.","unless","call"],
 ["Do not use 1 drop in the right eye every morning on Wednesday if dizzy, call the clinic.","if","use"],
] as const)("retains the originally qualified finite operand of a detached instruction, but never a new administration: %s",(source,relation,owner)=>{
 for(const text of [source,"Take 2 tablets at noon. "+source]){
  const n=text===source?0:2;
  for(const raw of wires(text))for(const src of [raw,...(["en","th"] as const).flatMap(l=>wires(formatSig(raw,"long",{locale:l,realizationMode:"normalized"}),l))]){
   const rows=importCanonicalCourse(src).stages.flatMap(s=>s.administrations),graphs=rows.flatMap(m=>m.syntax?.instructionGraph?[m.syntax.instructionGraph]:[]);
   const actions=graphs.flatMap(g=>g.actions);
   expect(actions.map(a=>[a.predicate.lemma,a.polarity])).toEqual([["use","negate"],["call",undefined]]);
   expect(actions[0].args).toEqual(expect.arrayContaining([expect.objectContaining({role:"amount",quantity:expect.objectContaining({value:1})}),expect.objectContaining({role:"site",coding:expect.objectContaining({code:"1290032005"})}),expect.objectContaining({role:"time",normalized:"MORN"}),expect.objectContaining({role:"time",normalized:"wed"})]));
   expect(graphs.flatMap(g=>g.relations?.filter(e=>e.condition).map(e=>[e.kind,g.actions[e.toActionIndex!].predicate.lemma,e.condition?.coding?.code])??[])).toEqual([[relation,owner,"404640003"]]);
   const drugs=rows.filter(r=>r.amounts?.length);expect(drugs.map(r=>r.amounts![0].quantity.value)).toEqual(n?[2]:[]);if(n)expect(drugs[0].predicate).toBeUndefined();
   expect(calculateTotalUnits({...args,dosage:src}).totalUnits).toBe(n*7);expect(nextDueDoses(src,args).map(v=>v.slice(11,16))).toEqual(Array(n?7:0).fill("12:00"));
  }
 }
});
