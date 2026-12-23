import {expect,it} from "vitest";
import {boundedPort,deriveBinary,deriveUnary,checkBoundedGrammar,fromLeft,fromRight,slot,oneOf,original} from "../../src/composition/bounded";
import {lexicalVocabulary} from "../../src/composition/vocabulary";
import {is} from "../../src/composition/kernel";
// These are actual source tables rather than a user-specified budget. Two
// homographs at one starting token have different immutable original owners.
it("does not multiply duplicate derivations of an endpoint tuple or pretend a far daughter's owner is rooted here",()=>{
 const v=lexicalVocabulary(["x","x"],x=>[x]), z=lexicalVocabulary(["z"],x=>[x]),owner=original();
 const H=boundedPort<{owner:object},string>("c.head",{owner},{lexical:v});
 const M=boundedPort<{},string>("c.adjunct",{},{lexical:z});
 const N=boundedPort<{owner:object},string>("c.near",{owner}),F=boundedPort<{owner:object},string>("c.far",{owner});
 const whole=boundedPort<{},string>("c.output",{}),any=boundedPort<{},string>("c.input",{},{lexical:"span"});
 const rs=[deriveUnary({id:"literal-near",input:H,out:N,assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_v,h)=>h.value}),
 ...["one","two","three","four","five","six"].map(id=>deriveBinary({id:"near/"+id,left:H,right:M,out:N,
    assign:{owner:fromLeft("owner")},selectedInputs:"left",realize:(_v,h)=>h.value})),
 deriveBinary({id:"far",left:any,right:H,out:F,assign:{owner:fromRight("owner")},selectedInputs:"right",realize:(_v,_x,h)=>h.value}),
 deriveBinary({id:"a+near",left:any,right:N,out:whole,assign:{},selectedInputs:"right",realize:(_v,_x,h)=>h.value}),
 deriveBinary({id:"a+far",left:any,right:F,out:whole,assign:{},selectedInputs:"right",realize:(_v,_x,h)=>h.value})];
 const cert=checkBoundedGrammar({lexicalPorts:[H,M,any],phraseRules:rs});
 expect(cert.rows.find(r=>r.id==="a+near")?.rightBucket).toBe("4"); // two possible extents × two original homographs
 expect(cert.rows.find(r=>r.id==="a+far")?.rightBucket).toBe("unbounded");
});
