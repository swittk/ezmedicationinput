import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,formatSig,toFhirR5Dosages} from "../../src";
import {graphSource,graphBlank,containsGraphSource} from "../../src/graph-source";
import type {CanonicalInstructionGraph} from "../../src/types";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
const detached=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
it("charges each graph only for its actual source, leaving the authored course available",()=>{
 for(const n of [1,2,4,8,16,32,64]){
  const warn="Do not chew",input=Array(n).fill(warn+". Take 1 tablet at noon.").join(" "),p=parseSig(input);
  expect(p.input).toBe(input);expect(p.meta.canonical.course.instruction).toBe(input);
  for(const w of wires(p)){
   const graphs=importCanonicalCourse(detached(w)).stages.flatMap(s=>s.administrations.flatMap(m=>m.syntax?.instructionGraph??[]));
   expect(graphs.length).toBe(n);let chars=0;
   for(const g of graphs){
    const off=g.sourceOffset??0;expect(input.slice(off,off+g.sourceText.length)).toBe(warn);
    expect(g.sourceText).toBe(warn);expect(g.actions.length).toBeGreaterThan(0);chars+=g.sourceText.length;
    for(const a of g.actions){expect(graphSource(g).slice(a.span.start,a.span.end)).toBe(input.slice(a.span.start,a.span.end));}
   }
   expect(chars).toBe(n*warn.length);
  }
 }
});
it("a discontinuous graph has no evidence in the gap, even blank or punctuation",()=>{
 const g:CanonicalInstructionGraph={sourceText:"Dose … noon",sourceOffset:7,
   sourceParts:[{start:7,end:11,textOffset:0},{start:90,end:94,textOffset:7}],actions:[]};
 expect(graphSource(g).slice(7,11)).toBe("Dose");
 expect(graphSource(g).slice(90,94)).toBe("noon");
 expect(graphSource(g).indexOf("noon")).toBe(90);expect(graphSource(g).indexOf("…")).toBe(-1);
 expect(graphSource(g).charAt(30)).toBe("");expect(graphBlank(g,11,90)).toBe(false);
 expect(containsGraphSource(g,10,91)).toBe(false);expect(graphSource(g).slice(10,91)).toBe("");
});
it("authentic Activity per selectable clock retains only that clock's authored text and original offsets across all carriers",()=>{
 for(const n of [2,4,8,16,32,64]){
  const clocks=Array.from({length:n},(_,i)=>String(1+Math.floor(i/60)).padStart(2,"0")+":"+String(i%60).padStart(2,"0"));
  const common="Take 1 tablet before surgery",input=common+" "+clocks.map(c=>"at "+c).join(" or ")+".",p=parseSig(input);
  for(const w of wires(p)){
   const members=importCanonicalCourse(detached(w)).stages.flatMap(s=>s.administrations);
   expect(members.length).toBe(n);let chars=0;
   for(const [i,m] of members.entries()){
    const g=m.syntax!.instructionGraph!;expect(g.sourceText).toContain(common);chars+=g.sourceText.length;
    expect(g.sourceText.match(/\d{2}:\d{2}/g)).toEqual([clocks[i]]);
    for(const piece of g.sourceParts??[])
     expect(graphSource(g).slice(piece.start,piece.end)).toBe(input.slice(piece.start,piece.end));
    expect(graphSource(g).indexOf(clocks[i])).toBe(input.indexOf(clocks[i]));
    if(i>0){expect(graphSource(g).indexOf(clocks[i-1])).toBe(-1);expect(g.sourceProjectionVerified).toBe(false);}
   }
   expect(chars).toBeLessThanOrEqual(n*(common.length+3+8));
   if(n===2)for(const lang of ["en","th"]as const){
    const label=formatSig(detached(w),"long",{locale:lang,realizationMode:"normalized"});
    const cold=parseSig(label,{locale:lang}).meta.canonical.course.stages.flatMap(s=>s.administrations);
    expect(cold.map(m=>m.schedule?.recurrence?.clocks?.[0]?.slice(0,5))).toEqual(clocks);
    for(const m of cold)expect(m.syntax?.instructionGraph?.actions.some(a=>a.args.some(v=>v.normalized==="surgery"||v.text.includes("surgery")))).toBe(true);
   }
  }
 }
},30000);
