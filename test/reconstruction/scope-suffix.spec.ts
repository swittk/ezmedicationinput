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
