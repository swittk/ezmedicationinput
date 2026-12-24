import {is} from "../../src/composition/kernel";
import {it,expect} from "vitest";
import {boundedPort,checkBoundedGrammar,deriveUnary,fromLeft,fromRight,literal,slot,original,finiteMeet,lexicalVocabulary,commonFinite,compileBoundedGrammar,deriveBinary,lexicalFact,oneOf} from "../../src/composition/bounded";
it("retains only a fact shared by both selected constituents for categorical agreement",()=>{
 const k=oneOf(null,"a","b"),m=boundedPort<{kind:string|null},string>("test.common-item",{kind:k},{lexical:"unit"});
 const out=boundedPort<{kind:string|null},string|null>("test.common-result",{kind:k});
 const g=compileBoundedGrammar({lexicalPorts:[m],phraseRules:[deriveBinary({id:"common",left:m,right:m,out,assign:{kind:commonFinite("kind","kind",null,"a","b")},selectedInputs:"none",realize:f=>f.kind})]});
 for(const a of [null,"a","b"])for(const b of [null,"a","b"]){const entries=[lexicalFact(m,0,1,{kind:a},{},"A"),lexicalFact(m,1,2,{kind:b},{},"B")];
 expect(g.parse(2,entries).at(out,0,2)[0].value).toBe(a===b?a:null);}
});
it("conditions both operands of a flat nonbottom meet but neither a mismatch nor an ordered minimum",()=>{
 const d=oneOf("none","agree","other"),owner=original();
 const near=boundedPort<{origin:object},string>("common.local",{origin:owner},{lexical:lexicalVocabulary(["h"],w=>[w])}),gap=boundedPort<{},string>("common.variable",{},{lexical:"span"});
 const left=boundedPort<{mode:string;origin:object},string>("common.left",{mode:d,origin:owner}),right=boundedPort<{mode:string},string>("common.right",{mode:d},{lexical:"unit"});
 const z=boundedPort<{mode:string;origin:object},string>("common.joined",{mode:d,origin:owner}),out=boundedPort<{},string>("common.result",{});
 const setup=[deriveUnary({id:"local",input:near,out:left,assign:{mode:literal("agree"),origin:fromLeft("origin")},selectedInputs:"left",realize:(_f,x)=>x.value}),
   deriveBinary({id:"remote",left:gap,right:near,out:left,assign:{mode:literal("other"),origin:fromRight("origin")},selectedInputs:"right",realize:(_f,_g,h)=>h.value})];
 const bucket=(flat:boolean,wanted:string)=>{
  const join=deriveBinary({id:"meet",left,right,out:z,assign:{mode:(flat?commonFinite:finiteMeet)("mode","mode","none","agree","other"),origin:fromLeft("origin")},selectedInputs:"left",realize:(_f,h)=>h.value});
  const stop=deriveBinary({id:"qualified",left:gap,right:z,out,rightRequires:[is(slot(z,"mode"),wanted)],assign:{},selectedInputs:"right",realize:(_f,_l,r)=>r.value});
  return checkBoundedGrammar({lexicalPorts:[near,gap,right],phraseRules:[...setup,join,stop]}).rows.find(r=>r.id==="qualified")!.rightBucket;
 };
 expect(Number(bucket(true,"agree"))).toBeLessThan(10);
 expect(bucket(true,"none")).toBe("unbounded");
 expect(bucket(false,"agree")).toBe("unbounded");
});
