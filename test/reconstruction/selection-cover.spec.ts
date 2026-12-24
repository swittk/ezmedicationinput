import {expect,it} from "vitest";
import {sourceAtoms,observedScalar} from "../../src/composition/shape";
import {selectionCover,compileCoverTest,type CoverResult} from "../../src/composition/kernel/selection-cover";
it("requires positive incidence for containment and disjointness; other coded values and missing selections stay unresolved",()=>{
 const d=observedScalar("string",true),layout={key:d};
 const t=selectionCover([["a",{partition:"p",members:["L"],exclusive:"u"}],["b",{partition:"p",members:["R"],exclusive:"u"}],["ab",{partition:"p",members:["L","R"],exclusive:"u"}],
 ["x",{partition:"x",members:["L"],exclusive:"u"}],["z",{partition:"z",members:["L"]}]]);
 const modes:CoverResult[]=["contains","disjoint","unresolved"];const check=modes.map(result=>compileCoverTest(layout,layout,{table:t,member:"key",selector:"key",result}));
 const issue=sourceAtoms(),atom=(key:string|null)=>issue(layout,{key},{source:{},start:0,end:1});
 for(const [member,selector,mode]of [["a","ab","contains"],["ab","a","unresolved"],["a","b","disjoint"],["x","ab","disjoint"],["z","ab","unresolved"],
  ["ab","z","unresolved"],["custom","custom","contains"],["custom","other","unresolved"],[null,null,"unresolved"],[null,"a","unresolved"]]as const){
  const a=atom(member),b=atom(selector);expect(modes.filter((_x,i)=>check[i].accept(a,b))).toEqual([mode]);}
 expect(()=>compileCoverTest(layout,{key:observedScalar("string")},{table:t,member:"key",selector:"key",result:"contains"})).toThrow(/domain/);
 expect(()=>selectionCover([["a",{partition:"p",members:["L"]}],["a",{partition:"p",members:["R"]}]])).toThrow(/Conflicting/);
});

it("does not cap the number of authored alternatives in a predefined selection",()=>{
 const wide=Array.from({length:77},(_,i)=>"member"+i),table=selectionCover([["all",{partition:"p",members:wide}],["tail",{partition:"p",members:wide.slice(-2)}]]);
 const d=observedScalar("string"),layout={key:d},t=compileCoverTest(layout,layout,{table,member:"key",selector:"key",result:"contains"});
 const issue=sourceAtoms(),atom=(key:string)=>issue(layout,{key},{source:{},start:0,end:1});
 expect(t.steps).toBeGreaterThanOrEqual(77);expect(t.accept(atom("tail"),atom("all"))).toBe(true);expect(t.accept(atom("all"),atom("tail"))).toBe(false);
});

it("intersects only specified qualifications; an absent member key cannot assert difference",()=>{
 const site=observedScalar("string",true),kind=observedScalar("string",true),layout={site,kind};
 const table=selectionCover([["left",{partition:"p",members:["left"]}],["right",{partition:"p",members:["right"]}]]);
 const modes:CoverResult[]=["contains","disjoint","unresolved"],tests=modes.map(result=>compileCoverTest(layout,layout,{table,member:"site",selector:"site",qualifiers:[["kind","kind"]],result}));
 const source=sourceAtoms(),issued=(site:string,kind:string|null)=>source(layout,{site,kind},{source:{},start:0,end:1});
 for(const [s,k,r,w] of [["left","X","X","contains"],["left","X","Y","disjoint"],["left",null,"X","unresolved"],["right",null,"X","disjoint"],["left","X",null,"contains"]] as const)
   expect(modes.filter((_,i)=>tests[i].accept(issued(s,k),issued("left",r)))).toEqual([w]);
 expect(()=>compileCoverTest(layout,layout,{table,member:"site",selector:"site",qualifiers:[["kind","site"]],result:"contains"})).toThrow(/qualifier/);
});
