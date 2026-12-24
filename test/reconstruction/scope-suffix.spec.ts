import {it,expect} from "vitest";
import {port} from "../../src/composition/kernel";
import {sourceRegion,compileRegions} from "../../src/composition/region";
it("takes suffixes at genuine local ends, without crossing an adjoining hard word or nested enclosure",()=>{
 const stop=port("hard",String),pair=port("pair",String),r=sourceRegion(stop,pair);
 const N=14,ends=new Int32Array(N+1);for(let i=3;i<=N;i++)ends[i]=3;for(let i=6;i<=N;i++)ends[i]=6;for(let i=11;i<=N;i++)ends[i]=11;
 const within=compileRegions(new Set([r.suffix.region]),new Map([[stop,ends]]),new Map([[pair,[{i:4,j:9}]]]),N,
   new Map([[stop,[{i:2,j:3},{i:5,j:6},{i:10,j:11}]]]),new Set([r.suffix.region]));
 expect(within(r.suffix,1,2)).toBe(true);expect(within(r.suffix,3,10)).toBe(true);
 expect(within(r.suffix,6,9)).toBe(true);expect(within(r.suffix,6,10)).toBe(false);
 expect(within(r.suffix,11,14)).toBe(true);expect(within(r.suffix,1,14)).toBe(false);
});

it("takes just the following local region's end, anchored by one actual lexical seam",()=>{
 const stop=port("following.stop",String),r=sourceRegion(stop).followingSuffix,n=12,ends=new Int32Array(n+1);
 const seams=[{i:3,j:4},{i:8,j:9}];for(const e of seams)for(let k=e.j;k<=n;++k)ends[k]=e.j;
 const within=compileRegions(new Set([r.region]),new Map([[stop,ends]]),new Map(),n,new Map([[stop,seams]]),new Set([r.region]));
 expect(within(r,0,8)).toBe(true);expect(within(r,2,8)).toBe(true);expect(within(r,5,12)).toBe(true);
 expect(within(r,0,7)).toBe(false);expect(within(r,0,12)).toBe(false);expect(within(r,3,8)).toBe(false);
 expect(()=>compileRegions(new Set([r.region]),new Map([[stop,ends]]),new Map(),n,new Map([[stop,[{i:2,j:4}]]]),new Set([r.region]))).toThrow();
});
