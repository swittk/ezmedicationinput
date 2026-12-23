import {lexicalActionHeadsAt,sourceOf} from "../../src/composition/grammar/action/head-source";
import {it,expect} from "vitest";
import {compileBoundedGrammar} from "../../src/composition/bounded";
import {measuredActionGrammar,measuredMemberPort,measuredLexicalReceipts,lexicalMeasuredHead} from "../../src/composition/grammar/action/certified";
import type {LocalNominal, LexicalHead} from "../../src/composition/grammar/action/terms";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import type {CompositionSourceContext} from "../../src/composition/source-context";

const g=compileBoundedGrammar(measuredActionGrammar);
function probe(s:string){
  const tokens=tokenize(s,{}),ctx:CompositionSourceContext={state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]};
  const facts=measuredLexicalReceipts(ctx);
  return {facts,c:g.parse(tokens.length,facts,[measuredMemberPort],tokens,ctx),tokens};
}
it("certifies the original single-token head and independent lexical quantity without a free Cartesian axis",()=>{
 expect(g.certificate.supported).toBe(true);
 const q=g.certificate.rows.find(r=>r.id==="action.discharge-measured-quantity")!;
 expect(q.issues).toEqual([]);expect(Number.isFinite(Number(q.leftBucket))).toBe(true);
 expect(g.certificate.global.find(s=>s.port==="action.constituent")?.via).toContain("finite-height");
 for(const [text,quantity,unit] of [["Take 2 tablets",2,"tab"],["รับประทานครั้งละ 2 เม็ด",2,"tab"],["Apply 1 g",1,"g"],["Instill 3 drops",3,"drop"]] as const){
   const {facts,c}=probe(text),m=c.best(measuredMemberPort)?.value;
   const a=facts.find(f=>f.port===lexicalMeasuredHead)?.selectedResult?.value as LexicalHead;
   const n=facts.find(f=>f.port.id==="action.quantity-atom")?.selectedResult?.value as LocalNominal;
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

it("does not read further tokens to rule out unlicensed multiword heads in the unit emitter",()=>{
 const text="alpha beta gamma",options={instructionActionMap:{[text]:{code:"clinic-three-word",definesDose:true,acceptsAmount:true}}};
 const tokens=tokenize(text,options),state=new ParserState(text,tokens);
 const limited=new Proxy(tokens,{get(target,key,receiver){if(key==="1"||key==="2")throw Error("Looked beyond licensed source");return Reflect.get(target,key,receiver);}});
 const ctx={tokens:limited,state,limit:3,options,dateSpans:[]};
 const matches:LexicalHead[]=[];
 lexicalActionHeadsAt(ctx,0,sourceOf(ctx),(_a,_b,h)=>matches.push(h),"unit");
 expect(matches).toHaveLength(0);
 const open={...ctx,tokens};
 lexicalActionHeadsAt(open,0,sourceOf(open),(_a,_b,h)=>matches.push(h),"registered");
 expect(matches.map(x=>x.definition.code)).toContain("clinic-three-word");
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
