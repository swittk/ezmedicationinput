import {expect,it} from "vitest";
import {boundedPort,checkBoundedGrammar,compileBoundedGrammar,declaredLexical,deriveBinary,deriveUnary,lexRead,lexicalVocabulary,oneOf,literal} from "../../src/composition/bounded";
import {originalIncidence} from "../../src/composition/lexical-incidence";
import {originalReceipts} from "../../src/composition/registered-source";
import {tokenText} from "../../src/composition/vocabulary";
import type {Token} from "../../src/parser-state";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";
it("uses every original span that belongs to the actual port, including a longer crossing spelling; unrelated lexical facts cannot bridge it",()=>{
 const vocab=(id:string,rows:string[][])=>{const v=lexicalVocabulary(rows,x=>x,tokenText<Token>("lower"));return boundedPort<{},string[]>(id,{},declaredLexical(v,{},lexRead("row")));};
 const a=vocab("cover.first",[["alpha"],["alpha","beta","gamma"]]),b=vocab("cover.second",[["gamma","omega"],["omega"]]),noise=vocab("cover.unrelated",[["gap"]]);
 const f=oneOf(true,false),d=boundedPort<{has:boolean},string[]>("cover.d",{has:f}),o=boundedPort<{},string[]>("cover.out",{});
 const grammar={lexicalPorts:[a,b,noise],phraseRules:[deriveUnary({id:"first",input:a,out:d,assign:{has:literal(true)},selectedInputs:"left",realize:(_f,l)=>l.value}),deriveBinary({id:"adjacent",left:d,right:b,out:o,assign:{},selectedInputs:"both",realize:(_f,l,r)=>l.value.concat(r.value)})]};
 expect(checkBoundedGrammar(grammar).supported).toBe(true);const installed=compileBoundedGrammar(grammar);
 for(const n of [1,4,16,64]){
   const s=Array(n).fill("alpha beta gamma omega").join(" gap "),tokens=tokenize(s,{}),c={tokens,state:new ParserState(s,tokens),limit:tokens.length,dateSpans:[]},facts=originalReceipts(grammar.lexicalPorts,c);
   const geo=originalIncidence(grammar,tokens.length,facts,tokens,c);
   expect(geo.coveredWidth(new Set([a,b]))).toBe(4);expect(geo.coveredWidth(new Set([a,b,noise]))).toBe(tokens.length);
   const p=installed.sourceCertificate(tokens.length,facts,tokens,c),chart=installed.parse(tokens.length,facts,[o],tokens,c);
   expect(p.supported).toBe(true);expect(chart.at(o,0,4)[0].value).toEqual(["alpha","beta","gamma","omega"]);
   if(n>1)expect(chart.at(o,0,9)).toHaveLength(0);
 }
});