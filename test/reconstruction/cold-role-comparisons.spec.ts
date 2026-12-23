import {expect,it} from "vitest";
import {DisjointPosting} from "../../src/composition/kernel/disjoint-support";
const k=["a","b","c","d","e","f","g"],roles=["x","y",...k];
function bit(i:number){const m:Record<string,boolean>={};for(let j=0;j<7;j++)m[k[j]]=!!(i&(1<<j));return m;}
const left=(i:number,common:boolean)=>({...bit(i),x:common||!(i%2),y:!common&&!!(i%2)});
const right=(i:number)=>({...bit(i),x:true,y:true});
it("charges cold support checks and actual word reads separately from zero matching rows, including incremental arrival",()=>{
 for(const common of [true,false])for(const interleaved of [true,false]){
  const p=new DisjointPosting<string>(roles),m={supportSetComparisons:0,supportIndexWordReads:0};
  let emitted=0;const all=()=>{for(let j=0;j<128;j++)for(const _ of p.candidates(right(j),m))emitted++;};
  for(let i=0;i<128;i++){p.add(left(i,common),String(i));if(interleaved)all();}if(!interleaved)all();
  expect(emitted).toBe(0);
  // Exactly one common-support test per right per nonempty growth interval.
  expect(m.supportSetComparisons).toBe(128*(interleaved?128:1));
  if(common)expect(m.supportIndexWordReads).toBe(0);
  else {expect(m.supportIndexWordReads).toBeGreaterThan(0);expect(m.supportIndexWordReads).toBeLessThanOrEqual(128*2*(interleaved?128:4));}
  const {supportSetComparisons:cc,supportIndexWordReads:ww}=m;all();expect(m).toEqual({supportSetComparisons:cc,supportIndexWordReads:ww});
  // A new, genuinely disjoint mask after the completed word boundary.
  // Two rows in its occupied class must be visible with NO old-class rerun.
  const eligible={...bit(1),x:false,y:false};p.add(eligible,"new");expect([...p.candidates(right(0),m)]).toEqual(["new"]);const before={...m};
  p.add(eligible,"late");expect([...p.candidates(right(0),m)]).toEqual(["new","late"]);expect(m).toEqual(before);
 }
});