import {expect,it} from "vitest";
import {boundedPort,deriveBinary} from "../../src/composition/bounded";
import {originalFact,sourceOccurrence} from "../../src/composition/original-source";
import {install,type GrammarFamily} from "../../src/composition/registry";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
import type {CompositionSourceContext as C} from "../../src/composition/source-context";
const first=boundedPort<{},object>("example.first",{},{lexical:"unit"}),second=boundedPort<{},object>("example.second",{},{lexical:"unit"});
const conclusion=boundedPort<{},string>("example.conclusion",{});
const pair=deriveBinary({id:"example.pair",left:first,right:second,out:conclusion,assign:{},realize:()=>"joined"});
const text="Take Take",tokens=tokenize(text,{}),context:C={state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]};
const [a,b]=tokens;
it("binds lexical authority to its original installed provider and port, not the union of declared inputs",()=>{
  const unauthorized:GrammarFamily={lexicalPorts:[first],phraseRules:[pair],lexicalReceipts:c=>[originalFact(c,second,1,2,{},b,b)]};
  const other:GrammarFamily={lexicalPorts:[second],phraseRules:[],lexicalReceipts:()=>[]};
  expect(()=>install([unauthorized,other])(context)).toThrow(/Undeclared provider output port/);
});
it("records the actual provider and original token occurrences even if spellings are identical",()=>{
  const issueA=(c:C)=>[originalFact(c,first,0,1,{},a,a)],issueB=(c:C)=>[originalFact(c,second,1,2,{},b,b)];
  const A:GrammarFamily={lexicalPorts:[first],phraseRules:[pair],lexicalReceipts:issueA};
  const B:GrammarFamily={lexicalPorts:[second],phraseRules:[],lexicalReceipts:issueB};
  const r=install([B,A])(context).best(conclusion)!;
  if(r.proof.kind!=="binary")throw Error("missing original join");
  for(const [p,source,producer] of [[r.proof.left,a,issueA],[r.proof.right,b,issueB]] as const){
    expect(p.proof.kind).toBe("lexical");if(p.proof.kind!=="lexical")throw Error("missing original lexical witness");
    expect(p.proof.source).toBe(source);expect(p.proof.producer).toBe(producer);
  }
});
it("rejects forged coordinates, unrelated token/span lookalikes, and a substituted selected payload",()=>{
  for(const bad of [
    (c:C)=>originalFact(c,first,0,1,{},c.tokens[1],a),
    (c:C)=>originalFact(c,first,0,1,{},sourceOccurrence(c,"word",1,2),a),
    (c:C)=>originalFact(c,first,0,1,{},Object.freeze({...sourceOccurrence(c,"word",0,1)}),a),
    (c:C)=>({...originalFact(c,first,0,1,{},a,a),selectedResult:{value:b}}),
    (c:C)=>({...originalFact(c,first,0,1,{},a,a),producer:{}})
  ]){
    expect(()=>install([{lexicalPorts:[first],phraseRules:[],lexicalReceipts:c=>[bad(c)]}])(context)).toThrow(/original|Unissued/);
  }
});
it("does not let a second provider replay even an intact receipt for a shared allowed port",()=>{
  let innocent:ReturnType<typeof originalFact>;
  const A:GrammarFamily={lexicalPorts:[first],phraseRules:[],lexicalReceipts:c=>[innocent=originalFact(c,first,0,1,{},a,a)]};
  const B:GrammarFamily={lexicalPorts:[first],phraseRules:[],lexicalReceipts:()=>[innocent]};
  expect(()=>install([A,B])(context)).toThrow(/Unissued/);
});

it("checks the authentic scanner match against the actual scope of its issuing provider",async()=>{
 const {functionalSource}=await import("../../src/composition/vocabulary");
 const recognizer=functionalSource<C["tokens"][number],object,C>((ts,i,c)=>({row:c.tokens[i],end:i+1}));
 const local=boundedPort<{},object>("example.functional",{},{lexical:recognizer});
 const make=(ctx:C,borrow:boolean)=>{
   const match=recognizer.at(ctx.tokens,0,borrow?{...ctx}:ctx)!;
   return [originalFact(ctx,local,0,1,{},ctx.tokens[0],match.row,0,match)];
 };
 const family=(borrow:boolean):GrammarFamily=>({lexicalPorts:[local],phraseRules:[],lexicalReceipts:c=>make(c,borrow)});
 expect(install([family(false)])(context).at(local,0,1)[0].value).toBe(a);
 expect(()=>install([family(true)])(context)).toThrow(/Unlicensed vocabulary occurrence/);
});
