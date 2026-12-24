import {expect,it} from "vitest";
import {sourceAtoms,observedScalar,oneOf,original} from "../../src/composition/shape";
import {selectionCover,compileCoverTest,compileCategoricalPairs,type CoverResult} from "../../src/composition/kernel/selection-cover";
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

it("filters only original registered categorical pairs, without reinterpreting homographs or raw strings as witnessed codes",()=>{
 const d=observedScalar("string",true),other=observedScalar("string"),kind=oneOf("L","R");
 const rows:[string,string][]=[["urn:a|x","R"],["urn:b|x","L"]];
 const t=compileCategoricalPairs({key:d},{side:kind},{left:"key",right:"side",rows});
 const alien=compileCategoricalPairs({key:other},{side:kind},{left:"key",right:"side",rows});
 rows.push(["urn:a|x","L"]);const issue=sourceAtoms();
 const a=issue({key:d},{key:"urn:a|x"},{source:{},start:0,end:1}),b=issue({key:d},{key:"urn:b|x"},{source:{},start:1,end:2});
 expect(t.accept(a,{side:"R"})).toBe(true);expect(t.accept(a,{side:"L"})).toBe(false);
 expect(t.accept(b,{side:"R"})).toBe(false);expect(t.accept({key:"urn:a|x"},{side:"R"})).toBe(false);
 expect(t.accept({key:null},{side:"R"})).toBe(false);expect(alien.accept(a,{side:"R"})).toBe(false);
 expect(()=>compileCategoricalPairs({key:original()},{side:kind},{left:"key",right:"side",rows})).toThrow();
 expect(()=>compileCategoricalPairs({key:d},{side:kind},{left:"key",right:"side",rows:[["urn:a|x","unknown"]]})).toThrow();
});

it("distinguishes a genuinely unrequested selection from a required but unavailable identity",()=>{
 const site=observedScalar("string",true),method=observedScalar("string",true),required=oneOf(true,false),layout={site,method,required};
 const table=selectionCover([]),modes:CoverResult[]=["contains","disjoint","unresolved"];
 const tests=modes.map(result=>compileCoverTest(layout,layout,{table,member:"site",selector:"site",result,qualifiers:[["method","method"]],requiredBy:"required"}));
 const source=sourceAtoms(),row=(m:string|null,r:boolean)=>source(layout,{site:null,method:m,required:r},{source:{},start:0,end:1});
 for(const [have,want,needed,mode] of [["a","a",false,"contains"],["a","a",true,"unresolved"],["b","a",true,"disjoint"],[null,"a",false,"unresolved"]] as const)
  expect(modes.filter((_,i)=>tests[i].accept(row(have,true),row(want,needed)))).toEqual([mode]);
 expect(()=>compileCoverTest(layout,layout,{table,member:"site",selector:"site",result:"contains",requiredBy:"method"})).toThrow(/Boolean/);
});
