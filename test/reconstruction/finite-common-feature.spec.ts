import {it,expect} from "vitest";
import {boundedPort,commonFinite,compileBoundedGrammar,deriveBinary,lexicalFact,oneOf} from "../../src/composition/bounded";
it("retains only a fact shared by both selected constituents for categorical agreement",()=>{
 const k=oneOf(null,"a","b"),m=boundedPort<{kind:string|null},string>("test.common-item",{kind:k},{lexical:"unit"});
 const out=boundedPort<{kind:string|null},string|null>("test.common-result",{kind:k});
 const g=compileBoundedGrammar({lexicalPorts:[m],phraseRules:[deriveBinary({id:"common",left:m,right:m,out,assign:{kind:commonFinite("kind","kind",null,"a","b")},selectedInputs:"none",realize:f=>f.kind})]});
 for(const a of [null,"a","b"])for(const b of [null,"a","b"]){const entries=[lexicalFact(m,0,1,{kind:a},{},"A"),lexicalFact(m,1,2,{kind:b},{},"B")];
 expect(g.parse(2,entries).at(out,0,2)[0].value).toBe(a===b?a:null);}
});