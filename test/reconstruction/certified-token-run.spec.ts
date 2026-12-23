import {expect,it} from "vitest";
import {tokenRunSuffix,sourceWork,verifyVocabulary} from "../../src/composition/vocabulary";
it("indexes immutable connector runs once, retains every start without claiming bounded end density",()=>{
 const words=new Set(["of","the"]),source=tokenRunSuffix<{lexicalKey:string}>(words,["lexicalKey"]);words.add("x");
 for(const n of [16,128,4096]){
   let reads=0;
   const tokens=Array.from({length:n+2},(_,i)=>new Proxy(Object.freeze({lexicalKey:i===0||i===n+1?"x":i%2?"of":"the"}),{
    getOwnPropertyDescriptor(o,k){reads++;return Object.getOwnPropertyDescriptor(o,k);}
   }));
   // Last queried before first; no direction or warm-cache assumption.
   for(let i=n+1;i>=0;i--){const m=source.at(tokens,i);
    if(i===0||i===n+1){expect(m).toBeUndefined();continue;}
    expect(m?.first).toBe(tokens[i]);expect(m?.last).toBe(tokens[n]);expect(m?.end).toBe(n+1);
    verifyVocabulary(source,m!,tokens,i,n+1);expect(source.at(tokens,i)).toBe(m);
    if(i===n)expect(()=>verifyVocabulary(source,m!,tokens,i-1,n+1)).toThrow();
   }
   expect(reads).toBe(n+2);
 }
 expect(source.maxWidth).toBeNull();expect(source.perEnd).toBeNull();expect(source.perStart).toBe(1);
 expect(sourceWork(source)?.basis).toBe("indexed-token-run");
});

import {wordWindow,windowMatches,wordWindowSteps} from "../../src/utils/lexical-window";
it("matches only declared fixed neighboring original fields, never functions, getters or the rest of the input",()=>{
 const allowed=new Set(["first"]);const r=wordWindow(["canonical","lower"],",.",[[{offset:-1,words:allowed},{offset:0,words:["term"]}]]);
 const t=[{canonical:".first,"},{lower:"term"},{get lower(){throw Error("distant term read");}}];
 expect(windowMatches(r,t,1)).toBe(true);allowed.clear();expect(windowMatches(r,t,1)).toBe(true);
 expect(windowMatches(r,[{lower:"other"},{lower:"term"}],1)).toBe(false);
 expect(()=>windowMatches(r,[{get lower(){throw Error("executed")}},t[1]],1)).toThrow("must be stored");
 expect(()=>wordWindowSteps({...r})).toThrow();expect(()=>wordWindow(["x"],"",[[{offset:Infinity,words:["x"]}]])).toThrow();
});
