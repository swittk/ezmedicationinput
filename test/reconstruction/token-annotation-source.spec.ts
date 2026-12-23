import {it,expect} from "vitest";
import {functionalTokenSource,verifyVocabulary} from "../../src/composition/vocabulary";
import {boundedPort,mappedLexical,compileBoundedGrammar,deriveBinary,oneOf} from "../../src/composition/bounded";
import {originalMatch} from "../../src/composition/original-source";
import {originalRoute} from "../../src/composition/grammar/action/route-source";
import {tokenize} from "../../src/parser";
import {ParserState,type Token} from "../../src/parser-state";
import type {CompositionSourceContext as C} from "../../src/composition/source-context";

it("does not trust a hidden endpoint or another occurrence, even when a token annotation contains span-like properties",()=>{
 const shape=Object.freeze({end:99}),v=functionalTokenSource<string,typeof shape>(()=>shape),input=["r","r"];
 const a=v.at(input,0)!,b=v.at(input,1)!;
 expect(v).toMatchObject({perStart:1,perEnd:1,maxWidth:1});expect(a).toMatchObject({start:0,end:1,row:shape});
 expect(b.start).toBe(1);expect(b.end).toBe(2);expect(v.at(input,0)).toBe(a);
 expect(()=>verifyVocabulary(v,a,input,0,2)).toThrow();expect(()=>verifyVocabulary(v,a,input,1,2)).toThrow();
 expect(()=>verifyVocabulary(v,{...a},input,0,1)).toThrow();expect(()=>v.at(input,2)).toThrow();
});
it("permits the same original clinical annotation on either side with one partner per coordinate",()=>{
 const yes=oneOf(true),p=boundedPort<{ok:true},string>("source.route",{ok:yes},mappedLexical(originalRoute,m=>({facet:{ok:true},value:m.row.route.code})));
 const v=functionalTokenSource<Token,string,C>(t=>t.lower==="x"?"x":undefined);
 const q=boundedPort<{ok:true},string>("source.word",{ok:yes},mappedLexical(v,m=>({facet:{ok:true},value:m.row})));
 const out=boundedPort<{},string>("source.combined",{});
 const rules=[deriveBinary({id:"pre",left:p,right:q,out,assign:{},selectedInputs:"left",realize:(_f,l)=>l.value}),deriveBinary({id:"post",left:q,right:p,out,assign:{},selectedInputs:"right",realize:(_f,_l,r)=>r.value})];
 const g=compileBoundedGrammar({lexicalPorts:[p,q],phraseRules:rules});
 expect(g.certificate.rows.every(r=>r.leftBucket==="1"&&r.rightBucket==="1")).toBe(true);
 for(const s of ["x orally","orally x"]){
  const tokens=tokenize(s,{}),ctx={tokens,state:new ParserState(s,tokens),limit:tokens.length,dateSpans:[]};
  const facts=tokens.flatMap((t,i)=>{const r=originalRoute.at(tokens,i,ctx),n=v.at(tokens,i,ctx);
   return r?[originalMatch(ctx,p,r,r.row.source)]:n?[originalMatch(ctx,q,n,t)]:[];});
  expect(g.parse(tokens.length,facts,[out],tokens,ctx).best(out)?.value).toBe("26643006");
 }
});