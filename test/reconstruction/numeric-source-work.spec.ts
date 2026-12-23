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
