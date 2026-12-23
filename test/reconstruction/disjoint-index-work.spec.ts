import {it,expect} from "vitest";
import {DisjointPosting} from "../../src/composition/kernel/disjoint-support";
it("rejects 128 different intersecting masks without a Cartesian scan and retains all opposed rows",()=>{
 const keys=["shared","free",...Array.from({length:7},(_,i)=>"b"+i)],m={supportSetComparisons:0,supportIndexWordReads:0},p=new DisjointPosting<number>(keys);
 function facet(i:number,shared:boolean,free=false){const a:Record<string,boolean>={shared,free};for(let b=0;b<7;b++)a["b"+b]=!!(i&(1<<b));return a;}
 for(let i=0;i<128;i++)p.add(facet(i,true),i);
 for(let rep=0;rep<2;rep++)for(let i=0;i<128;i++)expect([...p.candidates(facet(i,true),m)]).toEqual([]);
 expect(m).toEqual({supportSetComparisons:128,supportIndexWordReads:0});
 expect([...p.candidates(facet(0,false,true),m)]).toEqual(Array.from({length:128},(_,i)=>i));
 for(let i=1;i<128;i++){const matched=[...p.candidates(facet(i,false),m)];
  expect(matched).toEqual(Array.from({length:128},(_,j)=>j).filter(j=>(j&i)===0));}
 expect(m.supportIndexWordReads).toBeLessThanOrEqual(127*4*7);
 // Adding a new mask extends the existing query exactly beyond its cached cursor.
 p.add(facet(0,false,true),128);expect([...p.candidates(facet(127,true),m)]).toEqual([128]);
});
it("keeps append-only eligibility across partial final words and interleaved old/new matches",()=>{
 const keys=Array.from({length:9},(_,i)=>"b"+i),z={supportSetComparisons:0,supportIndexWordReads:0},p=new DisjointPosting<number>(keys);
 const f=(n:number)=>Object.fromEntries(keys.map((k,i)=>[k,!!(n&(1<<i))]));
 let last=0;
 for(let i=1;i<=130;i++){p.add(f(i),i);
  // The requester overlaps bit0: only even class values are possible.
  const actual=[...p.candidates(f(1),z)];expect(actual).toEqual(Array.from({length:Math.floor(i/2)},(_,j)=>(j+1)*2));
  const saved=z.supportIndexWordReads;expect(saved-last).toBeLessThanOrEqual(1);last=saved;
  expect([...p.candidates(f(1),z)]).toEqual(actual);expect(z.supportIndexWordReads).toBe(saved);
 }
 // New clinical rows for an existing class are realized without another membership lookup.
 p.add(f(2),999);expect([...p.candidates(f(1),z)]).toContain(999);expect(z.supportIndexWordReads).toBe(last);
});
