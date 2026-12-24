import {expect,it} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,nextDueDoses} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:4,frequencyDefaults:{byCode:{BID:["08:00","20:00"]}}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
it.each([
 ["Inhale 2 puffs BID and rinse mouth afterwards.","rinse_mouth","afterwards"],
 ["Inhale 2 puffs BID. Rinse mouth afterwards.","rinse_mouth","afterwards"],
 ["Inhale 2 puffs BID; wash hands subsequently.","wash","subsequently"],
 ["Inhale 2 puffs BID then rinse mouth thereafter.","rinse_mouth","thereafter"]
])("grounds the following care action in the selected prior administration, without another visit: %s",(s,head,word)=>{
 const check=(w:any,original?:true)=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.flatMap(r=>r.amounts??[]).map(a=>a.quantity?.value)).toEqual([2]);
  const graph=rows.find(r=>r.syntax?.instructionGraph?.relations?.some(e=>e.kind==="then"))?.syntax?.instructionGraph;
  const edge=graph?.relations?.find(e=>e.kind==="then"&&e.administrationSource&&graph.actions[e.toActionIndex].predicate.lemma===head);
  expect(edge).toBeDefined();
  if(original){expect(edge?.text).toBe(word);expect(edge?.span).toEqual({start:s.indexOf(word),end:s.indexOf(word)+word.length});}
  expect(nextDueDoses(w,q).map(d=>d.slice(11,16))).toEqual(["08:00","20:00","08:00","20:00"]);
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:8,unit:"puff"});
 };
 for(const w of wires(parseSig(s))){check(w,true);for(const locale of ["en","th"]){const l=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const d of wires(parseSig(l,{locale})))check(d);}}
});
it("cannot supply an order clock for a dangling adverb or choose a disjunct as the previous administration",()=>{
 for(const s of ["Take 1 tablet afterwards.","Rinse mouth afterwards.","Inhale 2 puffs BID or rinse mouth afterwards."]){
  for(const w of wires(parseSig(s)))expect(nextDueDoses(w,q)).toEqual([]);
 }
 for(const w of wires(parseSig("Inhale 2 puffs BID. Rinse mouth."))){
  const rs=importCanonicalCourse(w).stages.flatMap(s=>s.administrations.flatMap(a=>a.syntax?.instructionGraph?.relations??[]));
  expect(rs.some(r=>r.administrationSource&&r.kind==="then")).toBe(false);
 }
});
