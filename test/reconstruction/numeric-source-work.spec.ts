import {it,expect} from "vitest";
import {tokenize} from "../../src/parser";
import {doseUnitIndexAfter,medicationAmountAt} from "../../src/hpsg/quantity-lexicon";
it("indexes the complete original amount connector run once without shortening its authored extent",()=>{
  for(const n of [8,32,128,512,2048]){
    const input="1 "+"of ".repeat(n)+"tablet",raw=tokenize(input,{});
    let reads=0;
    const tokens=raw.map(t=>new Proxy(t,{get(o,k,rec){if(k==="canonical"||k==="lower")reads++;return Reflect.get(o,k,rec);}}));
    const ctx={tokens,limit:tokens.length};
    expect(medicationAmountAt(ctx,0)).toMatchObject({unit:"tab",end:tokens.length});
    for(let i=1;i<=n;i++)expect(doseUnitIndexAfter(ctx,i)).toBe(n+1);
    expect(reads).toBeLessThan(n*10+120);
    expect(doseUnitIndexAfter({...ctx,limit:n+1},1)).toBeUndefined();
    expect(doseUnitIndexAfter({...ctx,state:{consumed:new Set([tokens[n>>1].index])}},1)).toBeUndefined();
    expect(doseUnitIndexAfter(ctx,1)).toBe(n+1);
  }
});

it("reuses connector work across all transient numeral contexts in the physical lexical pass",()=>{
 for(const n of [8,64,256]){
  const src=Array(n).fill("1 of tablet").join("; "),terms=tokenize(src);let indexed=0;
  const tokens=new Proxy(terms,{get(target,k,receiver){if(typeof k==="string"&&/^[0-9]+$/u.test(k))indexed++;
    return Reflect.get(target,k,receiver);}});
  for(let i=1;i<terms.length;i+=4)expect(doseUnitIndexAfter({tokens,limit:tokens.length},i)).toBe(i+1);
  expect(indexed).toBeLessThan(terms.length*12);
  const invalid=tokenize(Array(n).fill("Take 1/0 of tablet").join(". "));expect(invalid.filter(x=>x.invalidFraction).length).toBe(n);
  expect(invalid.every((t,i)=>t.index===i)).toBe(true);
 }
});
