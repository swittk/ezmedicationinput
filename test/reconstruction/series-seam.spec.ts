import {it,expect} from "vitest";import {demandedSeams,seamIndex,type InputArc} from "../../src/composition/kernel/series-seam";
const arc=(from:number,to:number,marker:boolean,value:string,score=0)=>({from,to,marker,value,score});
it("answers distinct physical query pairs even when an authentic same-start term has a different maximal exit",()=>{
 const a=[arc(0,1,false,"A"),arc(0,3,false,"B"),arc(2,4,false,"C"),arc(4,5,false,"D"),arc(6,7,false,"E"),arc(1,2,true,"+"),arc(3,4,true,"-"),arc(5,6,true,"/")];
 const g=seamIndex(a,(a,b)=>a.localeCompare(b));expect(g.query(0,4)?.selected().map(x=>x.value)).toEqual(["A","+","C"]);expect(g.query(0,7)?.selected().map(x=>x.value)).toEqual(["B","-","D","/","E"]);expect(g.query(2,7)).toBeUndefined();
});
it("answers exact registered demands using a shared bounded seam without constructing all O(N²) valid source relations",()=>{
 for(const n of [8,32,128,256]){const arcs:InputArc<string>[]=[];
  for(let i=1;i<=n;i++){arcs.push(arc(i*4,i*4+1,false,"B"),arc(i*4-1,i*4+1,false,"A"),arc(i*4,i*4+2,false,"X"));if(i<n)arcs.push(arc(i*4+1,i*4+4,true,"M"));}
  const g=seamIndex(arcs,(a,b)=>a.localeCompare(b));for(let j=2;j<=n;j++){const receipt=g.query(3,j*4+2);expect(receipt).toBeDefined();
   expect(g.query((j-1)*4-1,j*4+2)?.selected().map(x=>x.value)).toEqual(["A","M","X"]);expect(g.query(j*4-1,j*4+2)).toBeUndefined();}
  expect(g.indexedStates).toBeLessThan(n*(16+12*Math.ceil(Math.log2(n))));expect(g.crossVisits).toBeLessThan(2*g.indexedStates+4*n);
 }
});
it("chooses the highest genuine complete-path score and requires an actual separator for a list",()=>{
 const arcs=[arc(0,3,false,"single",10),arc(0,1,false,"low",1),arc(0,1,false,"high",3),arc(1,2,true,"+"),arc(2,3,false,"right",2)];
 for(const xs of [arcs,[...arcs].reverse()]){const q=seamIndex(xs,(a,b)=>a.localeCompare(b));expect(q.query(0,3)?.score).toBe(5);expect(q.query(0,3)?.selected().map(x=>x.value)).toEqual(["high","+","right"]);expect(q.query(0,3,false)?.score).toBe(10);}
});

it("keeps authoritative original coverage ahead of ordinary scores in unique, competing and nested series",()=>{
 const arcs:InputArc<string>[]=[
  {from:0,to:1,marker:false,value:"caller",score:0,declaredCoverage:1},
  {from:1,to:2,marker:true,value:"+",score:0},
  {from:2,to:3,marker:false,value:"right",score:0}
 ];
 const rival={...arcs[0],value:"default",declaredCoverage:0,score:1_000_000};
 for(const xs of [arcs,[...arcs,rival],[rival,...arcs]])
  for(const nested of [false,true]){
   const proof=demandedSeams(xs,(a,b)=>a.localeCompare(b),{nested,intervals:[{start:0,end:3}]}).query(0,3)!;
   expect(proof.declaredCoverage).toBe(1);expect(proof.selected().map(x=>x.value)).toEqual(["caller","+","right"]);
  }
});
