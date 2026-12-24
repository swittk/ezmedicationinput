import {it,expect} from "vitest";import {boxedDomain,type BoxReceipt} from "../../src/composition/kernel/paired-rule";
const pair=(start:number,end:number):BoxReceipt=>({start,end,row:{}});
it("distinguishes both original entrance/exit regions without promoting a strict interior occurrence past an ancestor",()=>{
 const bounds=[pair(1,17),pair(2,13),pair(4,6),pair(7,9),pair(10,12),pair(14,16),pair(17,19)],d=boxedDomain(21,bounds,bounds);expect(d.size).toBe(7);
 for(let s=0;s<21;s++)for(let e=s+1;e<=21;e++){
 const explicit=bounds.every(b=>!(b.start<s&&s<b.end&&b.end<e||s<b.start&&b.start<e&&e<b.end));
 expect(d.admits(s,e),s+":"+e).toBe(explicit);}
 expect(d.admits(2,17)).toBe(true);expect(d.admits(3,17)).toBe(false);expect(d.admits(1,19)).toBe(true);expect(d.admits(14,19)).toBe(false);
});
it("retains every genuine nested box with unbounded nesting depth, and rejects a provider's crossed declarations",()=>{
 const n=2048,xs=Array.from({length:n},(_,i)=>pair(i,2*n-i)),d=boxedDomain(2*n,xs,xs);
 for(let i=0;i<n;i++){expect(d.admits(i,2*n-i)).toBe(true);if(i+1<n)expect(d.admits(i+1,2*n-i+1)).toBe(false);}
 expect(boxedDomain(8,[pair(1,5)],[pair(1,5)]).size).toBe(0);
 const sameRow=pair(1,5);expect(boxedDomain(8,[sameRow],[sameRow,{...sameRow,end:6}]).size).toBe(1);
 const crossing=[pair(1,5),pair(3,7)];expect(()=>boxedDomain(8,crossing,crossing)).toThrow(/Crossed original/);
});

it("licenses an unmarked split only off actual matched edges; a displaced or borrowed closing is not an edge",()=>{
 const a=pair(1,12),b=pair(3,8),c=pair(8,11),foreign=pair(13,15);
 const d=boxedDomain(16,[a,b,c,foreign],[a,b,c,{...foreign,row:{}},{...a,end:14}]);
 for(let i=0;i<=16;i++)expect(d.edgeAt(i)).toBe([1,3,8,11,12].includes(i));
});
import {localMaskEnvelope} from "../../src/composition/kernel/local-mask-envelope";
import {demandedSeams,type InputArc} from "../../src/composition/kernel/series-seam";
it("upper-bounds genuinely packed safe rows at both endpoints without forming all-span histories",()=>{
 const r=pair(2,10),q=pair(4,8),dom=boxedDomain(13,[r,q],[r,q]),boxes=dom.ribbons();expect(boxes.map(xs=>xs.length-1).reduce((a,b)=>a+b,0)).toBe(15);
 const fixed=[{roles:["a"],pairs:[[0,1],[1,2],[2,10],[4,5],[5,7],[10,11],[11,12]]},{roles:["b"],pairs:[[0,2],[2,4],[4,8],[7,9],[8,10],[11,13]]},{roles:["a","b"],pairs:[[1,2],[10,11]]}];
 const chart=new Map<string,{s:number;e:number;bits:number}>();
 function put(s:number,e:number,bits:number){if(!dom.admits(s,e))return;chart.set([s,e,bits].join("/"),{s,e,bits});}
 for(const f of fixed)for(const [s,e] of f.pairs)put(s,e,(f.roles.indexOf("a")>=0?1:0)|(f.roles.indexOf("b")>=0?2:0));
 for(const [s,e] of [[0,4],[2,10],[10,13]])put(s,e,4);
 for(let i=0;i<3;i++)for(const l of [...chart.values()])for(const r of [...chart.values()])if(l.e===r.s&&!(l.bits&r.bits))put(l.s,r.e,l.bits|r.bits);
 const g=localMaskEnvelope(13,boxes,4,fixed.map(x=>({width:2,roles:x.roles,begins:new Set(x.pairs.map(x=>x[0])),ends:new Set(x.pairs.map(x=>x[1]))})),[["limit"]])!;
 let pairVisits=0;for(const l of chart.values())for(const r of chart.values())if(l.e===r.s&&!(l.bits&r.bits))pairVisits++;
 for(const n of Array.from({length:14},(_,i)=>i)){let at=0,end=0;for(const v of chart.values())if(!(v.bits&4)){if(v.s===n)at++;if(v.e===n)end++;}
  expect(at).toBeLessThanOrEqual(g.start);expect(end).toBeLessThanOrEqual(g.end);}
 expect(pairVisits).toBeLessThanOrEqual((g.start+g.end)*chart.size);
});
it("switches only evaluation cost, never selects the first of competing complete paths",()=>{
 const arcs:InputArc<string>[]=[{from:0,to:1,marker:false,value:"b",score:0},{from:1,to:2,marker:true,value:"or",score:0},{from:2,to:3,marker:false,value:"c",score:3}];
 const d={nested:false,intervals:[{start:0,end:3}]},cmp=(a:string,b:string)=>a.localeCompare(b);
 const uniq=demandedSeams(arcs,cmp,d);expect(uniq.crossVisits).toBe(3);expect(uniq.query(0,3)?.score).toBe(3);
 for(const a of [arcs.concat({...arcs[0],value:"a",score:2}),[...arcs].reverse().concat({...arcs[0],value:"a",score:2})]){
  const s=demandedSeams(a,cmp,d);expect(s.query(0,3)?.selected().map(x=>x.value)).toEqual(["a","or","c"]);}
});
