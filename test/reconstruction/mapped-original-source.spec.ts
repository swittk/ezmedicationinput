import {expect,it} from "vitest";
import {boundedPort,deriveUnary,fromLeft,lexicalVocabulary,mappedLexical,oneOf,slot,tokenText} from "../../src/composition/bounded";
import {is} from "../../src/composition/kernel";
import {originalMatch,sourceOccurrence} from "../../src/composition/original-source";
import {install,type GrammarFamily} from "../../src/composition/registry";
import {ParserState,type Token} from "../../src/parser-state";
import type {CompositionSourceContext as C} from "../../src/composition/source-context";
import {tokenize} from "../../src/parser";
const words=["local","care"];
const rows=[{words,role:"admin" as const},{words,role:"advice" as const}];
const aliases=lexicalVocabulary<typeof rows[number],Token>(rows,row=>row.words,tokenText<Token>("lower"));
const role=oneOf("admin","advice"),p=boundedPort<{role:"admin"|"advice"},typeof rows[number]>("receipt.origin",{role},mappedLexical(aliases,m=>({facet:{role:m.row.role},value:m.row,preference:m.row.role})));
const q=boundedPort<{role:"admin"|"advice"},typeof rows[number]>("receipt.positive",{role});
const allow=deriveUnary({id:"receipt.only-signed-role",input:p,out:q,requires:[is(slot(p,"role"),"advice")],assign:{role:fromLeft("role")},realize:(_f,a)=>a.value});
const text="local care",tokens=tokenize(text,{}),ctx:C={tokens,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
const make=(c:C,m:ReturnType<typeof aliases.at>[number])=>originalMatch(c,p,m,sourceOccurrence(c,"clinic",m.start,m.end));
const family:GrammarFamily={lexicalPorts:[p],phraseRules:[allow],lexicalReceipts:c=>aliases.at(c.tokens,0).map(m=>make(c,m))};
it("keeps the exact clinical homograph row that licensed its role, selected result and original source",()=>{
 const c=install([family],[q])(ctx),v=c.best(q)!;
 expect(v.value).toBe(rows[1]);expect(c.at(p,0,2)).toHaveLength(2);
 if(v.proof.kind!=="unary"||v.proof.input.proof.kind!=="lexical")throw Error("missing original evidence");
 expect(v.proof.input.proof.vocabularyMatch).toBe(aliases.at(tokens,0)[1]);
 expect(v.proof.input.proof.producer).toBe(family.lexicalReceipts);
});
it("rejects substituting any same-spelling row, wrong source, duplicate or independently manufactured selected clinical object",()=>{
 for(const bad of [
  (c:C)=>{const a=aliases.at(c.tokens,0),f=make(c,a[0]);return [{...f,vocabularyMatch:a[1]}]},
  (c:C)=>{const a=aliases.at(c.tokens,0),f=make(c,a[0]);return [{...f,selectedResult:{value:a[1].row}}]},
  (c:C)=>{const a=aliases.at(c.tokens,0),f=make(c,a[0]);return [{...f,value:{role:"advice"}}]},
  (c:C)=>{const a=aliases.at(c.tokens,0),f=make(c,a[0]);return [{...f,preference:"advice"}]},
  (c:C)=>[originalMatch(c,p,aliases.at(c.tokens,0)[0],c.tokens[1])],
  (c:C)=>[make(c,aliases.at(c.tokens.slice(),0)[0])],
  (c:C)=>{const f=make(c,aliases.at(c.tokens,0)[0]);return [f,f]}
 ])expect(()=>install([{...family,lexicalReceipts:bad}],[q])(ctx)).toThrow();
});

it("can retain a genuine table match as the complete source without materializing the covered substring",()=>{
 const own:GrammarFamily={...family,lexicalReceipts:c=>aliases.at(c.tokens,0).map(m=>originalMatch(c,p,m))};
 const root=install([own],[q])(ctx).best(q)!;
 const child=root.proof.kind==="unary"?root.proof.input.proof:undefined;
 expect(child?.kind).toBe("lexical");
 if(child?.kind==="lexical"){
  expect(child.vocabularyMatch).toBe(aliases.at(tokens,0)[1]);expect(child.source).toBe(child.vocabularyMatch);
 }
 const copied={...aliases.at(tokens,0)[1]};
 expect(()=>install([{...family,lexicalReceipts:c=>[originalMatch(c,p,copied)]}])(ctx)).toThrow();
});
