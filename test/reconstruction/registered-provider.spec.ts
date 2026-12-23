import {expect,it} from "vitest";
import {boundedPort,compileBoundedGrammar,deriveBinary,declaredLexical,lexRead,lexicalVocabulary,mappedLexical,tokenText} from "../../src/composition/bounded";
import {install,type GrammarFamily} from "../../src/composition/registry";
import {originalReceipts} from "../../src/composition/registered-source";
import {originalMatch,sourceOccurrence} from "../../src/composition/original-source";
import {tokenize} from "../../src/parser";
import {ParserState,type Token} from "../../src/parser-state";
import type {CompositionSourceContext as C} from "../../src/composition/source-context";
const text="Take Take",tokens=tokenize(text,{}),context:C={state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]};
const [a,b]=tokens;
const make=(id:string)=>{
 const table=lexicalVocabulary<string,Token>(["take"],word=>[word],tokenText<Token>("lower"));
 return {table,p:boundedPort<{},Token>(id,{},declaredLexical(table,{},lexRead("source"),{source:"first"}))};
};
const left=make("example.left"),right=make("example.right"),out=boundedPort<{},string>("example.out",{});
const join=deriveBinary({id:"example.join",left:left.p,right:right.p,out,assign:{},selectedInputs:"none",realize:()=>"joined"});
const A:GrammarFamily={lexicalPorts:[left.p],phraseRules:[join]},B:GrammarFamily={lexicalPorts:[right.p],phraseRules:[]};
it("ignores an injected whole-family emitter; it cannot suppress the other original matched source",()=>{
 let calls=0;const injected={...A,lexicalReceipts(){calls++;throw Error("not an original source");}};
 expect(install([injected,B],[out])(context).best(out)?.value).toBe("joined");expect(calls).toBe(0);
});
it("identifies each issuer by its actual unique port and retains original same-spelling occurrences",()=>{
 const r=install([B,A],[out])(context).best(out)!;
 if(r.proof.kind!=="binary")throw Error("missing original join");
 for(const [p,source,issuer] of [[r.proof.left,a,left.p],[r.proof.right,b,right.p]] as const){
  if(p.proof.kind!=="lexical")throw Error("missing original lexical witness");
  expect(p.proof.source).toBe(source);expect(p.proof.producer).toBe(issuer);
 }
});
it("refuses an unmapped registered raw port and a port owned by two families",()=>{
 const naked=boundedPort<{},Token>("example.unmapped",{},{lexical:"unit"});
 expect(()=>install([{lexicalPorts:[naked],phraseRules:[]}])(context)).toThrow();
 expect(()=>install([A,B,{lexicalPorts:[left.p],phraseRules:[]}])(context)).toThrow();
});
it("refuses copied or displaced source witnesses even if original token spellings are identical",()=>{
 const m=left.table.at(tokens,0)[0];
 for(const source of [b,{...a},sourceOccurrence(context,"example",1,2),{...sourceOccurrence(context,"example",0,1)}])
  expect(()=>originalMatch(context,left.p,m,source)).toThrow();
 const f=originalReceipts([left.p],context)[0];
 expect(f.selectedResult?.value).toBe(a);expect(f.source).toBe(a);
});
it("does not accept a recognized row from an alternate vector or different source invocation",()=>{
 const [f]=originalReceipts([left.p],context);
 const g=compileBoundedGrammar({lexicalPorts:[left.p],phraseRules:[]});
 const issue={...f,producer:left.p}, scopes=new Map<object,C>([[left.p,context]]);
 expect(g.parse(2,[issue],[],tokens,undefined,scopes).at(left.p,0,1)[0].value).toBe(a);
 for(const [ts,sc] of [[tokens.slice(),context],[tokens,{...context}]] as const)
  expect(()=>g.parse(2,[issue],[],ts,undefined,new Map([[left.p,sc]]))).toThrow();
});

it("refuses arbitrary eager facet construction on an otherwise genuine fixed-work vocabulary in the public installer",()=>{
 const table=left.table;let calls=0;
 const p=boundedPort<{},Token>("example.authentic-but-unbounded",{},mappedLexical(table,m=>{calls++;return {facet:{},value:m.first};},{source:"first"}));
 expect(table.at(tokens,0)).toHaveLength(1);
 expect(()=>install([{lexicalPorts:[p],phraseRules:[]}],[p])(context)).toThrow();
 expect(calls).toBe(0);
});
