import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {it,expect} from "vitest";
import {parseSig,importCanonicalCourse,toFhirR5Dosages} from "../../src/index";
import {boundedPort,checkBoundedGrammar} from "../../src/composition/bounded";
import {hardBoundaryPort} from "../../src/composition/grammar/program/terminal";
import {unary} from "../../src/composition/kernel";
import {families,configuredFamily,install} from "../../src/composition/registry";

it("refuses an uncertified extra rule at the same entry used to install the live grammar",()=>{
  const port=hardBoundaryPort,out=boundedPort<{},number>("test.tainted",{});
  expect(()=>install([...families,{lexicalPorts:[],phraseRules:[
    unary({id:"test.undeclared-admission",input:port,out,apply:()=>({}),realize:()=>1})
  ]}])).toThrow(/Uncertified composition registry/);
  const rules=families.reduce((r,f)=>r.concat(f.phraseRules),[] as Array<(typeof families)[number]["phraseRules"][number]>);
  const ports=families.reduce((r,f)=>r.concat(f.lexicalPorts),[] as Array<(typeof families)[number]["lexicalPorts"][number]>);
  expect(checkBoundedGrammar({phraseRules:rules,lexicalPorts:ports}).supported).toBe(true);
  const dir=join(process.cwd(),"docs/composition-migration"), claimed:string[]=[];
  for(const file of readdirSync(dir))if(file.endsWith(".jsonl")){
    for(const line of readFileSync(join(dir,file),"utf8").trim().split("\n"))
      if(line.trim())claimed.push(...JSON.parse(line).installedOps??[]);
  }
  const installed=new Set(rules.map(r=>r.id));
  // Terminology-backed productions are instantiated when the original stock
  // EN/TH registrations are active, not on the empty declaration template.
  for(const locale of ["en","th"])for(const f of families){
    for(const r of configuredFamily(f,{locale}).phraseRules)installed.add(r.id);
  }
  expect(claimed.sort()).toEqual([...installed].sort());
});
it("exposes original measured quantities and does not discard an unsupported signed prefix",()=>{
  for(const source of ["Take 2 tablets.","รับประทานครั้งละ 2 เม็ด."]){
    const rows=parseSig(source).fhir;
    expect(rows.some(d=>d.doseAndRate?.some(r=>r.doseQuantity?.value===2))).toBe(true);
  }
  for(const source of ["Do not take 2 tablets.","Mix 2 tablets."])
    expect(parseSig(source).fhir.some(d=>d.doseAndRate?.some(r=>r.doseQuantity?.value===2))).toBe(false);
});

it("independent hard boundaries select every original measured member and do not terminate a signed comma list",()=>{
  const amounts=(source:string)=>{
    const result=parseSig(source);
    return [result.meta.canonical!.course,result.fhir,result.fhirNext,toFhirR5Dosages(result.fhirNext)].map(wire=>
      importCanonicalCourse(wire).stages.flatMap(s=>s.administrations).flatMap(a=>a.amounts??[]).map(a=>a.quantity?.value)
    );
  };
  for(const n of [2,4,8,16,32]){
    const values=Array.from({length:n},(_,i)=>i+1);
    const source=values.map(i=>"Take "+i+" tablets").join(n===2?". ":"; ")+".";
    expect(amounts(source)).toEqual([values,values,values,values]);
  }
  expect(amounts("Do not take 3 tablets, take 1 tablet.")).toEqual([[],[],[],[]]);
  // A true semicolon separates a prescription from an independently authored
  // preparation. The preparation does not dispense its material or erase the dose.
  const prepared=parseSig("Take 1 tablet; Mix 3 tablets.");
  for(const w of [prepared.meta.canonical!.course,prepared.fhir,prepared.fhirNext,toFhirR5Dosages(prepared.fhirNext)]){
    const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(a=>a.amounts??[]).map(x=>x.quantity.value)).toEqual([1]);
    const mix=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="mix");
    expect(mix?.args.some(a=>a.quantity?.value===3)).toBe(true);
  }
});
