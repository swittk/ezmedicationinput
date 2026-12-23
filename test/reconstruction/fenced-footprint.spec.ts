import {expect,it} from "vitest";
import {boundedPort,deriveUnary,deriveBinary,fromLeft,fromRight,checkBoundedGrammar,original} from "../../src/composition/bounded";
import {sourceRegion} from "../../src/composition/kernel";
import {lexicalVocabulary} from "../../src/composition/vocabulary";
import {onePhysicalFence,physicalWidth,include,concatenate,rectangleSize} from "../../src/composition/kernel/fenced-footprint";
it("unions actual displacement pairs rather than combining the largest unrelated prefix and suffix",()=>{
 const f={},pivot=onePhysicalFence(f),q=physicalWidth(0);const placements=new Set<string>();
 for(const [near,far] of [[7,42],[29,20],[27,22],[49,0],[6,3]]){
  const a=near?concatenate(physicalWidth(near),pivot)!:pivot;const b=far?concatenate(a,physicalWidth(far))!:a;
  include(q,b);for(let i=0;i<=near;i++)for(let j=0;j<=far;j++)placements.add(i+":"+j);
 }
 expect(rectangleSize(q.pivots.get(f)!)).toBe(placements.size);expect(placements.size).toBe(866);
 expect(concatenate(pivot,pivot)).toBeUndefined();expect(concatenate(onePhysicalFence({}),pivot)).toBeUndefined();
 expect(concatenate(physicalWidth(Number.MAX_SAFE_INTEGER),physicalWidth(2))).toBeUndefined();
});
it("does not smuggle an opposite-end original or second unrestricted variable span into the local source-root stratum",()=>{
 const any=boundedPort<{},string>("span",{},{lexical:"span"}),stop=boundedPort<{},string>("stop",{},{lexical:lexicalVocabulary(["."],v=>[v])});
 const f=sourceRegion(stop),remote=boundedPort<{},string>("fenced",{});
 // Reuse exactly the registered source axis; an incompatible fabricated
 // axis is refused already by deriveBinary.
 const axis=original(),head=boundedPort<{o:object},string>("head",{o:axis},{lexical:lexicalVocabulary(["h","h"],v=>[v])}),p=boundedPort<{o:object},string>("owner",{o:axis}),out=boundedPort<{},string>("out",{});
 const dist=deriveUnary({id:"authentic suffix",input:any,out:remote,fromRegion:f.suffix,assign:{},selectedInputs:"left",realize:(_f,x)=>x.value});
 const legal=deriveBinary({id:"head and authentic suffix",left:head,right:remote,out:p,assign:{o:fromLeft("o")},selectedInputs:"left",realize:(_f,h)=>h.value});
 const accept=deriveBinary({id:"receive",left:any,right:p,out,assign:{},selectedInputs:"right",realize:(_f,_a,h)=>h.value});
 const g={lexicalPorts:[head,stop,any],phraseRules:[dist,legal,accept]};const good=checkBoundedGrammar(g);
 expect(good.supported).toBe(true);expect(good.fencedExtentEvidence.find(v=>v.rule==="receive")?.variable[0].roots).toBe(2);
 const bad=deriveBinary({id:"remote unrestricted owner",left:any,right:head,out:p,assign:{o:fromRight("o")},selectedInputs:"right",realize:(_f,_a,h)=>h.value});
 const c=checkBoundedGrammar({...g,phraseRules:[...g.phraseRules,bad]});expect(c.supported).toBe(false);
 expect(c.rows.find(r=>r.id==="receive")?.rightBucket).toBe("unbounded");expect(c.fencedExtentEvidence.some(v=>v.rule==="receive")).toBe(false);
});
