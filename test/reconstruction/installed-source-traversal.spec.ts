import {expect,it} from "vitest";
import {boundedPort,endingSource,functionalSource,lexicalVocabulary,mappedLexical,tokenText} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";
import {tokenize} from "../../src/parser";import {ParserState,type Token} from "../../src/parser-state";
import type {CompositionSourceContext as C} from "../../src/composition/source-context";
it("the same traversal publishes every homograph and original overlap and honors either physical endpoint",()=>{
 const text="Take Take Take",tokens=tokenize(text,{}),c:C={tokens,limit:tokens.length,state:new ParserState(text,tokens),dateSpans:[]};
 const rows=[{words:["take"],sense:"one"},{words:["take"],sense:"two"},{words:["take","take"],sense:"overlap"}];
 const v=lexicalVocabulary<(typeof rows)[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const read=mappedLexical(v,m=>({facet:{},value:m.row.sense}),{source:"match"});
 const p=boundedPort<{},string>("all",{},read);
 let starts=0,ends=0;
 const a=functionalSource<Token,number,C>((t,i)=>{starts++;return {end:t.length,row:i}});
 const b=endingSource<Token,number,C>((t,e)=>{ends++;return {start:0,row:e}});
 const A=boundedPort<{},number>("a",{},mappedLexical(a,m=>({facet:{},value:m.row}),{source:"match"}));
 const B=boundedPort<{},number>("b",{},mappedLexical(b,m=>({facet:{},value:m.row}),{source:"match"}));
 const facts=originalReceipts([p,A,B],c);
 expect([starts,ends]).toEqual([3,3]);expect(facts).toHaveLength(14);
 expect(facts.filter(f=>f.port===p).map(f=>[f.start,f.end,f.selectedResult?.value])).toEqual([
 [0,1,"one"],[0,1,"two"],[0,2,"overlap"],[1,2,"one"],[1,2,"two"],[1,3,"overlap"],[2,3,"one"],[2,3,"two"]]);
 expect(facts.filter(f=>f.port===A).map(f=>[f.start,f.end])).toEqual([[0,3],[1,3],[2,3]]);
 expect(facts.filter(f=>f.port===B).map(f=>[f.start,f.end])).toEqual([[0,1],[0,2],[0,3]]);
});