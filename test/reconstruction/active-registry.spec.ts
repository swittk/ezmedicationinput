import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {it,expect} from "vitest";
import {parseSig} from "../../src/index";
import {boundedPort,checkBoundedGrammar} from "../../src/composition/bounded";
import {unary} from "../../src/composition/kernel";
import {families,install} from "../../src/composition/registry";

it("refuses an uncertified extra rule at the same entry used to install the live grammar",()=>{
  const port=boundedPort<{},number>("test.raw",{}, {lexical:"unit"}),out=boundedPort<{},number>("test.tainted",{});
  expect(()=>install([...families,{lexicalPorts:[port],lexicalReceipts:()=>[],phraseRules:[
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
  expect(claimed.sort()).toEqual(rules.map(r=>r.id).sort());
});
it("exposes original measured quantities and does not discard an unsupported signed prefix",()=>{
  for(const source of ["Take 2 tablets.","รับประทานครั้งละ 2 เม็ด."]){
    const rows=parseSig(source).fhir;
    expect(rows.some(d=>d.doseAndRate?.some(r=>r.doseQuantity?.value===2))).toBe(true);
  }
  for(const source of ["Do not take 2 tablets.","Mix 2 tablets."])
    expect(parseSig(source).fhir.some(d=>d.doseAndRate?.some(r=>r.doseQuantity?.value===2))).toBe(false);
});
