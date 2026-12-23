import {expect,it} from "vitest";
import {proofOrder,Rank} from "../../src/composition/kernel/proof-order";
import {boundedPort,oneOf,original,mappedLexical,lexicalVocabulary,tokenText,deriveUnary,deriveBinary,fromLeft,compileBoundedGrammar} from "../../src/composition/bounded";
import {originalReceipts} from "../../src/composition/registered-source";
function verify(n:number,reverse=false,prefer=true){
 const heads=lexicalVocabulary([{surface:"h",meaning:1},{surface:"h",meaning:2}],a=>[a.surface],tokenText<any>("lower")),tails=lexicalVocabulary(["x"],x=>[x],tokenText<any>("lower"));
 const k=original();
 const head=boundedPort<{o:object},number>("h",{o:k},mappedLexical(heads,(m,c,s:object)=>({facet:{o:s},value:m.row.meaning,preference:prefer?String(m.row.meaning):undefined}),{source:"match"}));
 const unit=boundedPort<{},number>("u",{},mappedLexical(tails,()=>({facet:{},value:1}),{source:"match"}));
 const sequence=boundedPort<{o:object},number>("s",{o:k}),out=boundedPort<{},number>("p",{});
 const g=compileBoundedGrammar({lexicalPorts:[head,unit],phraseRules:[
 deriveUnary({id:"first",input:head,out:sequence,atStart:true,assign:{o:fromLeft("o")},selectedInputs:"left",realize:(_f,a)=>a.value}),
 deriveBinary({id:"next",left:sequence,right:unit,out:sequence,atStart:true,assign:{o:fromLeft("o")},selectedInputs:"both",realize:(_f,a,b)=>a.value+b.value}),
 deriveUnary({id:"closed",input:sequence,out,assign:{},selectedInputs:"left",realize:(_f,a)=>a.value})]});
 const tokens=Array.from({length:n},(_,i)=>({index:i,sourceStart:i,sourceEnd:i+1,lower:i?"x":"h",original:i?"x":"h"})),c={tokens,limit:n,state:{input:"h"+"x".repeat(n-1)},dateSpans:[]};
 const facts=originalReceipts([head,unit],c as any),chart=g.parse(n,reverse?[...facts].reverse():facts,[out],tokens,c);const best=chart.best(out)!;expect(chart.metrics.realizationCalls).toBe(0);return {m:chart.metrics,supports:best.supports.length,value:best.value};
}
it("keeps both original readings and the same preferred complete meaning without scanning ranked proof histories",()=>{
 for(const n of [8,16,32,64,128,256])for(const reverse of [false,true]){
  const {m,supports,value}=verify(n,reverse);
  expect(supports).toBe(2);expect(value).toBe(n);expect(m.binaryAttempts).toBe(2*n-2);
  const h=Math.ceil(1.45*Math.log2(m.rankNodes+2));
  expect(m.rankTreeSteps).toBeLessThan((m.lexicalOffers+m.unaryAttempts+m.binaryAttempts+m.states)*8*(h+1)*(h+1));
 }
});
it("never walks equivalent but separately owned proof histories",()=>{
 for(const n of [8,32,256]){const {m,supports}=verify(n,false,false);
  expect(supports).toBe(2);expect(m.rankTreeSteps).toBe(0);expect(m.rankComparisons).toBe(n);}
});
it("matches recursive lexical order after rotations on distinct mixed left/right proofs, regardless of insertion order",()=>{
 const w={rankNodes:0,rankTreeSteps:0,rankComparisons:0};
 const reference=(a:Rank|undefined,b:Rank|undefined):number=>a===b?0:!a?-1:!b?1:
  a.preference!==b.preference?(a.preference<b.preference?-1:1):
  a.local!==b.local?(a.local<b.local?-1:1):reference(a.left,b.left)||reference(a.right,b.right);
 for(const reverse of [false,true]){
  const o=proofOrder(w),items:Rank[]=[];
  for(let i=0;i<32;i++){const j=reverse?31-i:i;items[j]=o.intern({local:"head"+(j%7),preference:String(j%5)});}
  for(let i=0;i<192;i++){
   const q={local:"step"+(i%3),left:items[(i*13+3)%items.length],right:items[(i*27+8)%items.length]};
   const r=o.intern(q);expect(o.intern(q)).toBe(r);items.push(r);
  }
  for(let i=0;i<items.length;i++)for(let j=i%13;j<items.length;j+=13)
   expect(Math.sign(o.compare(items[i],items[j]))).toBe(Math.sign(reference(items[i],items[j])));
 }
});

it("only materializes the winning proof once, without the host call stack even at depth 4096",()=>{
 const {m,supports,value}=verify(4096);expect(value).toBe(4096);expect(supports).toBe(2);
 // 4096 original lexical readings, one open, 4095 extensions, one close.
 expect(m.realizationCalls).toBe(8193);
});
