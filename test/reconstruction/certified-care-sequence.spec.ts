import {recognize,families} from "../../src/composition/registry";
import {checkBoundedGrammar} from "../../src/composition/bounded";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";
import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
function routes(text:string){
 const raw=parseSig(text),c=raw.meta.canonical.course!;
 return [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))].flatMap(p=>
   [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w))));
}
const instant="2027-01-04T00:00:00Z";
function weekly(w:unknown):number|undefined{return calculateTotalUnits({dosage:w as Parameters<typeof importCanonicalCourse>[0],from:instant,orderedAt:instant,
 durationValue:7,durationUnit:"d",timeZone:"UTC",eventClock:{NOON:"12:00"}}).totalUnits;}
it("authors Then only from a real connective and never makes the nonmedication procedure into a dose or prerequisite stage",()=>{
 for(const [s,side] of [["Wash both eyes; then take 1 tablet at noon.","administrationTarget"],["Take 1 tablet at noon then wash both eyes.","administrationSource"]] as const)
  for(const w of routes(s)){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),g=rows.find(r=>r.syntax?.instructionGraph?.relations?.some(e=>e.kind==="then"&&e[side]))?.syntax?.instructionGraph;
   expect(g?.actions.some(a=>a.predicate.lemma==="wash"&&a.args.some(v=>v.coding?.code==="40638003"))).toBe(true);
   expect(rows.flatMap(r=>r.amounts?.map(d=>d.quantity.value)??[])).toEqual([1]);expect(weekly(w)).toBe(7);
  }
 const p=parseSig("Wash both eyes. Take 1 tablet at noon.").meta.canonical.course!;
 expect(p.stages.flatMap(s=>s.administrations).flatMap(r=>r.syntax?.instructionGraph?.relations??[]).some(e=>e.kind==="then")).toBe(false);
});

it("links distinct original treatment and instruction roles without signing the dose, guarding both, or inventing Then",()=>{
 for(const [text,quantity,signed,condition,edge] of [
  ["Do not crush and take 2 tablets at noon.",2,"crush",false,"and"],["Take 2 tablets at noon and do not crush.",2,"crush",false,"and"],
  ["If dizzy, do not crush and take 2 tablets at noon.",2,"crush",true,"and"],["Take 2 tablets at noon and if dizzy do not crush.",2,"crush",true,"and"],
  ["Do not take 3 tablets at 08:00 and take 1 tablet at noon.",1,"take",false,"and"],
  ["If dizzy, do not crush, then take 1 tablet at noon.",1,"crush",true,"administrationTarget"],
  ["Take 1 tablet at noon, then do not crush.",1,"crush",false,"administrationSource"],
  ["Take 1 tablet at noon then if dizzy do not take 3 tablets at 08:00.",1,"take",true,"administrationSource"],
 ] as const){
  const tokens=tokenize(text),ctx={state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]};
  const chart=recognize.withSourceCertificate(ctx),p=chart.best(completedUtterance)!.value;
  if(edge==="and")expect(p.links.some(e=>e.kind==="coordination"&&text.slice(e.sourceRange.start,e.sourceRange.end).trim()==="and"),text).toBe(true);
  expect(chart.sourceCertificate?.supported).toBe(true);
  for(const w of routes(text)){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),g=rows.map(r=>r.syntax?.instructionGraph).find(g=>g?.actions.some(a=>a.predicate.lemma===signed&&a.polarity==="negate"))!;
   const idx=g.actions.findIndex(a=>a.polarity==="negate"&&a.predicate.lemma===signed);
   expect(idx,text).toBeGreaterThanOrEqual(0);
   expect(g.relations?.some(e=>e.kind==="if"&&e.toActionIndex===idx&&e.condition?.coding?.code==="404640003")??false).toBe(condition);
   if(edge!=="and")expect(g.relations?.some(e=>e.kind==="then"&&e.toActionIndex===idx&&e[edge]),text).toBe(true);
   if(signed==="take"){const args=g.actions[idx].args;expect(args.some(a=>a.quantity?.value===3)).toBe(true);
    expect(args.some(a=>a.role==="time"&&a.normalized?.slice(0,5)==="08:00")).toBe(true);}
   expect(rows.flatMap(x=>x.amounts?.map(a=>a.quantity.value)??[])).toEqual([quantity]);
   expect(rows.find(x=>x.amounts?.length)?.predicate).toBeUndefined();expect(weekly(w),text).toBe(7*quantity);
  }
 }
});

it("admits the two roles only from their registered opposing source buckets",()=>{
 const proof=checkBoundedGrammar({lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)});
 expect(proof.supported).toBe(true);
 let last=0;
 for(const n of [1,2,4,8,16,32]){
  const text=Array.from({length:n},()=> "Do not crush and take 1 tablet at noon").join(". ")+".";
  const tokens=tokenize(text),ctx={state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]};
  const chart=recognize.withSourceCertificate(ctx);
  expect(chart.best(completedUtterance)?.value.members).toHaveLength(2*n);
  const rows=chart.sourceCertificate?.rows.filter(r=>r.id==="procedure.explicit-mixed-link"||r.id==="procedure.mixed-events");
  expect(rows).toHaveLength(2);for(const r of rows!)expect(Number(r.pairFactor)).toBeLessThanOrEqual(Number(proof.rows.find(a=>a.id===r.id)!.pairFactor));
  if(last)expect(chart.metrics.binaryAttempts).toBeLessThan(2.5*last);last=chart.metrics.binaryAttempts;
 }
});
