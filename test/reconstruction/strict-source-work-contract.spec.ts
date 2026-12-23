import {it,expect} from "vitest";
import {boundedPort,compileBoundedGrammar,declaredLexical,checkLexicalWork,lexConst,lexRead,mappedLexical,oneOf,readMatched} from "../../src/composition/bounded";
import {functionalTokenSource,lexicalVocabulary,storedToken} from "../../src/composition/vocabulary";

it("refuses suffix work even through a one-token annotator with a one-token output",()=>{
 type T={word:string;idx:number};let read=0;const ts=Array.from({length:128},(_,idx)=>({word:"x",idx}));
 const table=functionalTokenSource<T,number,{tokens:T[]}>((_t,i,c)=>{
  for(let j=i;j<c.tokens.length;j++)read+=c.tokens[j].word.length;return i;
 });
 const p=boundedPort<{},number>("audit.functional-token",{},declaredLexical(table,{},lexRead("row")));
 const spec={lexicalPorts:[p],phraseRules:[]};expect(compileBoundedGrammar(spec).certificate.supported).toBe(true);
 expect(()=>compileBoundedGrammar(spec,{requireLexicalWork:true})).toThrow(/lexical work/i);
 const ctx={tokens:ts};for(let i=0;i<ts.length;i++)table.at(ts,i,ctx);expect(read).toBe(8256);
});
it("refuses callback selection even when both lexical endpoints come from a finite physical vocabulary",()=>{
 const t=lexicalVocabulary(["x"],s=>[s]);let visits=0;
 const p=boundedPort<{},string>("audit.arbitrary-mapper",{},mappedLexical(t,(m,c:{tokens:readonly string[]})=>{for(const _ of c.tokens)visits++;return {facet:{},value:m.row}}));
 expect(checkLexicalWork({lexicalPorts:[p]}).supported).toBe(false);expect(visits).toBe(0);
});
it("keeps both actual overlapping rows while deferring unreached clinical output; computed token fields are not admitted as data paths",()=>{
 const t=lexicalVocabulary([{words:["a"],k:"x"},{words:["a","b"],k:"y"}],r=>r.words);
 let calls=0;const p=boundedPort<{k:string},string>("audit.finite",{k:oneOf("x","y")},
 declaredLexical(t,{k:lexRead("row","k")},{realize:({match})=>{calls++;return match.row.k}}));
 const ts=["a","b"],ctx={tokens:ts},g=compileBoundedGrammar({lexicalPorts:[p],phraseRules:[]},{requireLexicalWork:true});
 const facts=t.at(ts,0).map(m=>readMatched(p,m,ctx,m));const chart=g.parse(2,facts,[p],ts,ctx);
 expect(calls).toBe(0);expect(chart.at(p,0,1)).toHaveLength(1);expect(chart.best(p)?.value).toBe("y");expect(calls).toBe(1);
 let getters=0;const bad={get word(){getters++;return "x"}};
 const stored=storedToken<typeof bad,string>("word");const q=boundedPort<{},number>("audit.original-data",{},declaredLexical(stored,{},lexConst(1)));
 expect(checkLexicalWork({lexicalPorts:[q]}).supported).toBe(true);expect(()=>stored.at([bad],0)).toThrow(/computed/i);expect(getters).toBe(0);
});
