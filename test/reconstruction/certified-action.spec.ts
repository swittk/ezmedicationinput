import {magnitudeGrammar} from "../../src/composition/grammar/quantity/magnitude";
import {measurementGrammar} from "../../src/composition/grammar/quantity/measurement";
import {unitGrammar} from "../../src/composition/grammar/quantity/unit";
import type {GrammarFamily} from "../../src/composition/family";
const withQuantity=(a:GrammarFamily)=>({lexicalPorts:[...a.lexicalPorts,...magnitudeGrammar.lexicalPorts,...measurementGrammar.lexicalPorts,...unitGrammar.lexicalPorts],phraseRules:[...a.phraseRules,...magnitudeGrammar.phraseRules,...measurementGrammar.phraseRules,...unitGrammar.phraseRules]});
import {originalReceipts} from "../../src/composition/registered-source";
import {it,expect} from "vitest";
import {compileBoundedGrammar,hasLexicalMapping} from "../../src/composition/bounded";
import {measuredActionGrammar,measuredMemberPort,bareMeasure} from "../../src/composition/grammar/action/certified";
import type {LocalNominal, LexicalHead} from "../../src/composition/grammar/action/terms";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import type {CompositionSourceContext} from "../../src/composition/source-context";

const family=withQuantity(measuredActionGrammar),g=compileBoundedGrammar(family);
function probe(s:string){
  const tokens=tokenize(s,{}),ctx:CompositionSourceContext={state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};
  const facts=originalReceipts(family.lexicalPorts,ctx);
  return {facts,c:g.parse(tokens.length,facts,[measuredMemberPort],tokens,ctx),tokens};
}
it("certifies the original lexical head and independent lexical quantity without a free Cartesian axis",()=>{
 expect(g.certificate.supported).toBe(true);
 const q=g.certificate.rows.find(r=>r.id==="action.discharge-measured-quantity")!;
 expect(q.issues).toEqual([]);expect([q.leftBucket,q.rightBucket].some(b=>Number.isFinite(Number(b)))).toBe(true);
 expect(measuredActionGrammar.lexicalPorts.every(hasLexicalMapping)).toBe(true);
 expect(g.certificate.global.find(s=>s.port==="action.constituent")?.via).toContain("finite-height");
 for(const [text,quantity,unit] of [["Take 2 tablets",2,"tab"],["รับประทานครั้งละ 2 เม็ด",2,"tab"],["Apply 1 g",1,"g"],["Instill 3 drops",3,"drop"]] as const){
   const {facts,c,tokens}=probe(text),m=c.best(measuredMemberPort)?.value;
   const a=m!.selectedAction!.head!;
   expect(facts.some(f=>f.selectedResult?.value===a)).toBe(true);
   const n=c.at(bareMeasure,a.source.last.index+1,tokens.length)[0]?.value??c.at(bareMeasure,tokens.length-2,tokens.length)[0]?.value;
   expect(m?.administration?.quantity).toBe(m?.synsem.head.dose);
   expect(m?.administration?.owner).toBe(m?.synsem.head.dose?.actionBinding?.frame);
   expect(m!.selectedAction!.head!.frame).toBe(a.frame);
   expect(m!.administration!.owner.args).toContain(n.argument);
   expect(m!.synsem.head.dose?.actionBinding?.argument).toBe(n.argument);
   expect(m!.synsem.head.dose).toMatchObject({value:quantity,unit});
 }
});
it.each(["Do not take 3 tablets","Hold 3 tablets","Repeat 3 tablets","Mix 3 tablets","Zorbix 3 tablets","Wash hands","3 tablets","Take","Take ครั้งละ ครั้งละ 3 เม็ด"])("cannot publish an eligible measured member for %s",(text)=>{
 expect(probe(text).c.best(measuredMemberPort)).toBeUndefined();
});

it("issues no more than one core measure and one independently licensed dotted extent per original start",async()=>{
 const {originalQuantity,dottedQuantity}=await import("../../src/composition/grammar/action/quantity-source");
 expect(originalQuantity).toMatchObject({perStart:1,perEnd:null,maxWidth:null});
 expect(dottedQuantity).toMatchObject({perStart:1,perEnd:null,maxWidth:null});
 for(const [text,unit,dot] of [["Take 600 mg. per day","mg",true],["รับประทาน 600 มก. ต่อวัน","mg",true],["Take 2 tablets. Wash hands.","tab",false]] as const){
  const tokens=tokenize(text,{}),ctx:CompositionSourceContext={tokens,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
  const p=originalQuantity.at(tokens,1,ctx)!;expect(p.row.dose?.unit).toBe(unit);
  expect(originalQuantity.at(tokens,1,ctx)).toBe(p);
  const d=dottedQuantity.at(tokens,1,ctx);expect(Boolean(d)).toBe(dot);
  if(d){expect(d.end).toBe(p.end+1);expect(d.row.dose).toBe(p.row.dose);expect(d.row.source.last.original).toBe(".");}
 }
});
