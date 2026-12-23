import { expect, it } from "vitest";
import { binary, lexeme, port } from "../../src/composition/kernel";
import { install, type GrammarFamily } from "../../src/composition/registry";
import type { HpsgClauseContext } from "../../src/hpsg/rule-context";

const first=port<{source:object}>("example.first",x=>[x.source]);
const second=port<{source:object}>("example.second",x=>[x.source]);
const conclusion=port<string>("example.conclusion",x=>x);
const pair=binary({id:"example.pair",left:first,right:second,out:conclusion,apply:()=>"joined"});
const a={original:"same"},b={original:"same"};
const context={limit:2} as HpsgClauseContext;
it("binds lexical authority to its original installed provider and port, not the union of declared inputs",()=>{
  const unauthorized:GrammarFamily={lexicalPorts:[first],phraseRules:[pair],
    lexicalReceipts:()=>[lexeme(second,1,2,{source:b},b)]};
  const other:GrammarFamily={lexicalPorts:[second],phraseRules:[],lexicalReceipts:()=>[]};
  expect(()=>install([unauthorized,other])(context)).toThrow(/Undeclared provider output port/);
});
it("records the actual provider and original source occurrence, not user-supplied provenance",()=>{
  const adversarial={...lexeme(first,0,1,{source:a},a), producer:{}};
  const issueA=()=>[adversarial], issueB=()=>[lexeme(second,1,2,{source:b},b)];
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
