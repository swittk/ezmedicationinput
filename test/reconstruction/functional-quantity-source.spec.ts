import {expect,it} from "vitest";
import {originalQuantity,dottedQuantity} from "../../src/composition/grammar/action/quantity-source";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
it("visits the actual measured vocabulary once per source position, including longest untrimmed connector runs and true dotted alias alternatives",()=>{
 for(const n of [16,64,256,1024])for(const shape of ["long","many","abbreviated","punctuated"]){
  const text=shape==="long"?"1 "+"of ".repeat(n)+"tablet":Array(n).fill(shape==="many"?"1 of tablet":shape==="abbreviated"?"600 มก.":"2 tablets.").join(" ");
  const original=tokenize(text,{});let reads=0;
  const tokens=new Proxy(original,{get(t,k,r){if(typeof k==="string"&&/^[0-9]+$/.test(k))reads++;return Reflect.get(t,k,r);}});
  const ctx={tokens,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
  let amount=0,dotted=0;reads=0;
  for(let i=0;i<tokens.length;i++){
   const a=originalQuantity.at(tokens,i,ctx),b=dottedQuantity.at(tokens,i,ctx);
   if(a){amount++;expect(a.first).toBe(tokens[i]);expect(a.last).toBe(tokens[a.end-1]);
     expect(a.row.source.first).toBe(a.first);expect(a.row.source.last).toBe(a.last);
     if(shape==="long")expect(a.end).toBe(tokens.length);}
   if(b){dotted++;expect(b.end).toBe(a!.end+1);expect(b.row.source.first).toBe(a!.first);expect(b.last).toBe(tokens[b.end-1]);}
   expect(originalQuantity.at(tokens,i,ctx)).toBe(a);expect(dottedQuantity.at(tokens,i,ctx)).toBe(b);
  }
  expect(amount).toBe(shape==="long"?1:n);expect(dotted).toBe(shape==="abbreviated"?n:0);
  // Fixed constant work at every remaining position. This regression bound
  // accompanies the cached per-start functions + suffix incidence proof; it
  // does not establish a total parsing or wall-clock certificate.
  expect(reads).toBeLessThan(25*tokens.length+200);
 }
});