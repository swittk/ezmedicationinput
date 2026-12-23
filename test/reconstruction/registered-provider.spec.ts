import {expect,it} from "vitest";
import {boundedPort,deriveBinary,lexicalFact} from "../../src/composition/bounded";
import {install,type GrammarFamily} from "../../src/composition/registry";
import type {CompositionSourceContext} from "../../src/composition/source-context";
const first=boundedPort<{},object>("example.first",{},{lexical:"unit"});
const second=boundedPort<{},object>("example.second",{},{lexical:"unit"});
const conclusion=boundedPort<{},string>("example.conclusion",{});
const pair=deriveBinary({id:"example.pair",left:first,right:second,out:conclusion,assign:{},realize:()=>"joined"});
const a={original:"same"},b={original:"same"};
const context={limit:2} as CompositionSourceContext;
it("binds lexical authority to its original installed provider and port, not the union of declared inputs",()=>{
  const unauthorized:GrammarFamily={lexicalPorts:[first],phraseRules:[pair],
    lexicalReceipts:()=>[lexicalFact(second,1,2,{},b,b)]};
  const other:GrammarFamily={lexicalPorts:[second],phraseRules:[],lexicalReceipts:()=>[]};
  expect(()=>install([unauthorized,other])(context)).toThrow(/Undeclared provider output port/);
});
it("records the actual provider and original source occurrence, not user-supplied provenance",()=>{
  const adversarial={...lexicalFact(first,0,1,{},a,a), producer:{}};
  const issueA=()=>[adversarial], issueB=()=>[lexicalFact(second,1,2,{},b,b)];
  const registerA:GrammarFamily={lexicalPorts:[first],phraseRules:[pair],lexicalReceipts:issueA};
  const registerB:GrammarFamily={lexicalPorts:[second],phraseRules:[],lexicalReceipts:issueB};
  const r=install([registerB,registerA])(context).best(conclusion)!;
  expect(r.proof.kind).toBe("binary");
  if(r.proof.kind!=="binary")throw Error("missing original join");
  const left=r.proof.left, right=r.proof.right;
  expect([left.start,left.end,right.start,right.end]).toEqual([0,1,1,2]);
  for(const [proof,source,producer] of [[left.proof,a,issueA],[right.proof,b,issueB]] as const){
    expect(proof.kind).toBe("lexical");
    if(proof.kind!=="lexical")throw Error("missing original lexical witness");
    expect(proof.source).toBe(source);expect(proof.producer).toBe(producer);
  }
});
