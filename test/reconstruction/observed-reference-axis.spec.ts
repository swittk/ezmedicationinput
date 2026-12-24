import {it,expect} from "vitest";
import {agree} from "../../src/composition/kernel";
import {boundedPort,compileBoundedGrammar,deriveBinary,deriveUnary,observedScalar,oneOf,slot,literal,lexicalFact} from "../../src/composition/bounded";

it("keeps an unfilled reference unjoinable and unifies only equal original witnessed scalars",()=>{
 const identity=observedScalar("string",true),required=observedScalar("string");
 const arg=boundedPort<{key:string|null},string>("ref.operand",{key:identity},{lexical:"unit"});
 const empty=boundedPort<{},string>("ref.unsatisfied-head",{},{lexical:"unit"});
 const out=boundedPort<{},string>("ref.agreement",{});
 const absent=deriveUnary({id:"ref.open",input:empty,out:arg,assign:{key:literal(null)},selectedInputs:"left",realize:(_f,x)=>x.value});
 const match=deriveBinary({id:"ref.equal",left:arg,right:arg,out,unify:[agree(slot(arg,"key"),slot(arg,"key"))],
   assign:{},selectedInputs:"both",realize:(_f,l,r)=>l.value+"/"+r.value});
 const engine=compileBoundedGrammar({lexicalPorts:[arg,empty],phraseRules:[absent,match]});
 const check=(a:string|null,b:string|null)=>engine.parse(2,[lexicalFact(arg,0,1,{key:a},{},"L"),lexicalFact(arg,1,2,{key:b},{},"R")],[out]).best(out)?.value;
 expect(check("right","right")).toBe("L/R");expect(check("right","left")).toBeUndefined();
 expect(check(null,"right")).toBeUndefined();expect(check(null,null)).toBeUndefined();
 expect(engine.parse(2,[lexicalFact(empty,0,1,{},{},"none"),lexicalFact(empty,1,2,{},{},"none")],[out]).best(out)).toBeUndefined();
 expect(()=>deriveUnary({id:"ref.invent",input:empty,out:arg,assign:{key:literal("right")},selectedInputs:"left",realize:(_f,x)=>x.value})).toThrow();
 const nonnull=boundedPort<{key:string},string>("ref.required",{key:required});
 expect(()=>deriveUnary({id:"ref.invent-missing",input:empty,out:nonnull,assign:{key:literal(null)},selectedInputs:"left",realize:(_f,x)=>x.value})).toThrow();
});

it("a contrast needs a witnessed difference; one unfilled feature cannot be used as a false negative",()=>{
 const site=oneOf(null,"R","L"),form=oneOf(null,"drop","tab"),a=boundedPort<{site:string|null;form:string|null},string>("contrast.a",{site,form},{lexical:"unit"});
 const b=boundedPort<{},string>("contrast.out",{}),r=deriveBinary({id:"contrast",left:a,right:a,out:b,different:[["site","site"],["form","form"]],
   assign:{},selectedInputs:"both",realize:(_f,l,r)=>l.value+r.value});
 const g=compileBoundedGrammar({lexicalPorts:[a],phraseRules:[r]});
 const pair=(site:string|null,form:string|null)=>g.parse(2,[lexicalFact(a,0,1,{site:"R",form:"drop"},{},"a"),lexicalFact(a,1,2,{site,form},{},"b")],[b]).best(b)?.value;
 expect(pair(null,null)).toBeUndefined();expect(pair(null,"drop")).toBeUndefined();expect(pair("R",null)).toBeUndefined();
 expect(pair("L",null)).toBe("ab");expect(pair(null,"tab")).toBe("ab");expect(pair("R","drop")).toBeUndefined();
});