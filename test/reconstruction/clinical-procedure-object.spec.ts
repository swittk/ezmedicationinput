import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,formatSig,calculateTotalUnits,toFhirR5Dosages} from "../../src";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {families} from "../../src/composition/registry";import {compileGrammar,lexicalInputVerifier} from "../../src/composition/kernel";import {checkLexicalWork} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";import {unclassifiedWords} from "../../src/composition/grammar/nominal/source";import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
const g={lexicalPorts:families.flatMap(f=>f.lexicalPorts),phraseRules:families.flatMap(f=>f.phraseRules)};
const query={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",eventClock:{NOON:"12:00"}};
function wires(s:string,locale?:string){const p=parseSig(s,locale?{locale}:{});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
function all(s:string){const raw=wires(s),labels=new Map<string,string>();for(const w of raw)for(const l of ["en","th"])labels.set(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l);return [...raw,...Array.from(labels,([label,l])=>wires(label,l)).flat()];}
function ctx(s:string){const tokens=tokenize(s);return {tokens,state:new ParserState(s,tokens),limit:tokens.length,dateSpans:[]};}
it.each(["measuring cup","lilac decanter","amber snifter"])("retains the actual unregistered Object %s and both separately owned water arguments, not drug quantity",object=>{
 for(const w of all("Rinse the "+object+" with water, then discard the water.")){
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),graph=rows.flatMap(a=>a.syntax?.instructionGraph?[a.syntax.instructionGraph]:[]).find(x=>x.actions.some(f=>f.predicate.lemma==="rinse"))!;
  const r=graph.actions.findIndex(a=>a.predicate.lemma==="rinse"),d=graph.actions.findIndex(a=>a.predicate.lemma==="discard"),target=graph.actions[r].args.find(a=>a.role===(object==="measuring cup"?"container":"object"));
  // The physical stock cup is a Container. A true English article may remain
  // in the original NP; the unknown head and its qualifier must remain intact.
  expect(target?.text?.replace(/^the /i,"")).toBe(object);expect(target?.coding).toBeUndefined();
  expect(graph.actions[r].args.some(a=>a.role==="substance"&&a.relation==="with")).toBe(true);expect(graph.actions[d].args.some(a=>a.role==="substance"&&!a.relation)).toBe(true);
  expect(graph.relations?.some(e=>e.kind==="then"&&e.fromActionIndex===r&&e.toActionIndex===d)).toBe(true);
  expect(rows.flatMap(a=>a.amounts??[])).toEqual([]);expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(0);
 }});
it("honors original device or Site rather than relabeling it as an opaque Object; does not manufacture a treatment",()=>{
 for(const [source,role,code] of [["Rinse the spacer with water.","object","464036000"],["Rinse the mouth with water.","site","123851003"]] as const){
  const acts=importCanonicalCourse(wires(source)[0]).stages.flatMap(s=>s.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
  expect(acts.some(a=>a.args.some(x=>x.role===role&&[x.coding,...x.codings??[]].some(y=>y?.code===code)))).toBe(true);}
 for(const text of ["Take Zorbix q6h","Rinse the cobalt bowl. Take Zorbix at 08:00.","Do not rinse the cobalt bowl then discard the water."]){
  const p=parseSig(text),rows=importCanonicalCourse(p.fhir).stages.flatMap(s=>s.administrations);
  expect(rows.flatMap(a=>a.amounts??[])).toEqual([]);
  const label=formatSig(p.fhir,"long",{locale:"en",realizationMode:"normalized"});
  if(text.includes("Zorbix"))expect(label.toLowerCase()).toContain("zorbix");
  else expect(rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(a=>a.predicate.lemma==="rinse").every(a=>a.polarity==="negate")).toBe(true);}});
it("keeps longer original local sequences without converting OR to Then or transferring another dose",()=>{
 for(const s of ["Rinse the cobalt bowl with water then discard the water then wash hands.","Rinse the cobalt bowl with water then discard the water then take 2 tablets at noon."]){
  const p=parseSig(s),rows=importCanonicalCourse(p.fhir).stages.flatMap(s=>s.administrations),gg=rows.flatMap(x=>x.syntax?.instructionGraph?[x.syntax.instructionGraph]:[]);
  expect(gg.some(g=>g.relations?.filter(r=>r.kind==="then").length===2)).toBe(true);expect(calculateTotalUnits({...query,dosage:p.fhir}).totalUnits).toBe(s.includes("2 tablets")?4:0);}
 const choice=parseSig("Rinse the spacer with water or discard the water.");expect(choice.meta.leftoverText).toBeFalsy();
 const rr=importCanonicalCourse(choice.fhir).stages.flatMap(s=>s.administrations);expect(rr.some(r=>r.syntax?.instructionGraph?.relations?.some(l=>l.kind==="then"))).toBe(false);expect(rr.flatMap(r=>r.amounts??[])).toEqual([]);});
it("issues only maximal original word runs; negative evidence cannot be transported to a different installed vocabulary",()=>{
 const c=ctx("Rinse the cobalt snifter with water, then take 2 tablets at noon."),facts=originalReceipts(g.lexicalPorts,c);
 expect(facts.filter(f=>f.port===unclassifiedWords).map(f=>c.tokens.slice(f.start,f.end).map(t=>t.original).join(" "))).toEqual(["cobalt snifter"]);
 const missing=originalReceipts(g.lexicalPorts.filter(p=>p.id!=="material.original-substance"),c),wrong=missing.find(f=>f.port===unclassifiedWords)!;
 expect(()=>lexicalInputVerifier(new Set(g.lexicalPorts),c.limit,c.tokens,c)(wrong)).toThrow(/different registered vocabulary/);
 expect(checkLexicalWork(g).ports.find(p=>p.id===unclassifiedWords.id)?.work).toMatchObject({basis:"uncovered-original-words",perOrdinaryPostingReads:2});});
it("preserves N local Actions and N-1 actual directed edges without accumulating live clinical history",()=>{
 const e=compileGrammar(g,"runtime"),rows:number[][]=[];
 for(const n of [2,4,8,16,32,64]){const s=Array.from({length:n},(_,i)=>i%2?"discard the water":"rinse the cobalt snifter with water").join(" then "),c=ctx(s),f=originalReceipts(g.lexicalPorts,c);
  const run=e.parse(c.limit,f,[completedUtterance],c.tokens,c);rows.push([n,run.metrics.binaryAttempts,run.metrics.states]);
  const m=parseSig(s).meta.canonical.clauses[0].instructionGraph!;expect(m.actions.length).toBe(n);expect(m.relations?.length).toBe(n-1);}
 const last=rows.at(-1)!,prior=rows.at(-2)!;expect(last[1]).toBeLessThan(prior[1]*2.4);expect(last[2]).toBeLessThan(prior[2]*2.4);});
