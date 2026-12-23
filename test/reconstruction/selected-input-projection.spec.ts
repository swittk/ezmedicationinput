import {expect,it} from "vitest";
import {boundedPort,deriveBinary,compileBoundedGrammar,lexicalFact} from "../../src/composition/bounded";
it("omits a marker payload even when that marker was necessary for admission, and protects omitted roles",()=>{
 const l=boundedPort<{},number>("l",{},{lexical:"unit"}),r=boundedPort<{},number>("r",{},{lexical:"unit"}),out=boundedPort<{},number>("out",{});
 let invoked=0;
 const lex=[{...lexicalFact(l,0,1,{}, {},0),selectedResult:{get value():number{invoked++;throw Error("not read");}}},lexicalFact(r,1,2,{}, {},42)];
 function parse(misuse:boolean){const rule=deriveBinary({id:"read-right",left:l,right:r,out,selectedInputs:"right",assign:{},realize:(_f,a,b)=>misuse?a.value:b.value});
   return compileBoundedGrammar({lexicalPorts:[l,r],phraseRules:[rule]}).parse(2,lex,[out]);}
 const g=parse(false);expect(g.metrics.realizationCalls).toBe(0);expect(g.best(out)!.value).toBe(42);
 expect(g.best(out)!.value).toBe(42);expect(invoked).toBe(0);expect(g.metrics.realizationCalls).toBe(2);
 expect(()=>parse(true).best(out)!.value).toThrow("Undeclared selected-result daughter");expect(invoked).toBe(0);
});
