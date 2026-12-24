import {expect,it}from "vitest";
import {boundedPort,compileBoundedGrammar,checkBoundedGrammar,declaredLexical,deriveBinary,fromLeft,fromRight,lexRead,lexicalVocabulary,observedScalar,tokenRunSuffix,tokenText}from "../../src/composition/bounded";
import{ParserState,type Token}from "../../src/parser-state";import{tokenize}from "../../src/parser";import{originalReceipts}from "../../src/composition/registered-source";
function fixture(column:"row"|"first"){
 const key=tokenText<Token>("lower"),pre=tokenRunSuffix<Token>(["lead"],["lower"]),prefix=boundedPort<{},string>("example.variable-introduction",{},declaredLexical(pre,{},lexRead("first","original")));
 const names=[{word:"marked",label:"left"},{word:"marked",label:"right"}],lex=lexicalVocabulary<typeof names[number],Token>(names,r=>[r.word],key);
 const domain=observedScalar("string"),mark=boundedPort<{address:string},string>("example.address",{address:domain},declaredLexical(lex,{address:lexRead(column,column==="row"?"label":"original")},lexRead("row","label")));
 const step=boundedPort<{},string>("example.step",{},declaredLexical(lexicalVocabulary<string,Token>(["step"],r=>[r],key),{},lexRead("row")));
 const p=boundedPort<{address:string},string>("example.scoped-sequence",{address:domain}),ports=[mark,step,prefix];
 const seed=deriveBinary({id:"example.original-address",left:prefix,right:mark,out:p,atStart:true,assign:{address:fromRight("address")},selectedInputs:"right",realize:(_f,_l,r)=>r.value});
 const carry=deriveBinary({id:"example.continuation",left:p,right:step,out:p,atStart:true,assign:{address:fromLeft("address")},selectedInputs:"left",realize:(_f,l)=>l.value});
 return{ports,p,g:{lexicalPorts:ports,phraseRules:[seed,carry]}};
}
it("original table semantics remain finite across an arbitrarily displaced source and a growing scoped term",()=>{
 const f=fixture("row"),g=compileBoundedGrammar(f.g,{requireLexicalWork:true}),s="lead ".repeat(47)+"marked "+"step ".repeat(51),tokens=tokenize(s,{}),ctx={tokens,state:new ParserState(s,tokens),limit:tokens.length,dateSpans:[]};
 const chart=g.parse(tokens.length,originalReceipts(f.ports,ctx),undefined,tokens,ctx);
 expect(chart.at(f.p,0,tokens.length).map(x=>x.value).sort()).toEqual(["left","right"]);
});
it("does not turn the same registered spelling into a finite bound for an original-token projection",()=>{
 const f=fixture("first");expect(checkBoundedGrammar(f.g).supported).toBe(false);
 expect(()=>compileBoundedGrammar(f.g,{requireLexicalWork:true})).toThrow();
});
