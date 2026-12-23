import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src/index";
function wires(s:string){const p=parseSig(s);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
function measure(x:ReturnType<typeof wires>[number]){return importCanonicalCourse(x).stages.flatMap(s=>s.administrations).flatMap(m=>m.amounts??[]).map(a=>a.range?[a.range.low?.value,a.range.high?.value,a.range.low?.unit]:[a.quantity?.value,a.quantity?.unit]);}
it.each([
 ["Take two and three quarters to three tablets at noon",2.75,3,"tab"],
 ["Take half to three quarters of a tablet at noon",0.5,0.75,"tab"],
 ["Take 1 mg to 2 mg at noon",1,2,"mg"],
 ["รับประทาน 2 ถึง 3 เม็ด ตอนเที่ยง",2,3,"tab"],
 ["Inject 1 to 2 million units at noon",1e6,2e6,"U"],
] as const)("reopens the selected original interval on all carriers in both labels: %s",(s,low,high,u)=>{
 const original=wires(s);for(const w of original){expect(measure(w),s).toEqual([[low,high,u]]);
 for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const target of wires(label))expect(measure(target),label).toEqual([[low,high,u]]);}}
});
it.each(["Take 3 mg to 2 mg at noon","Take 1 mg to 2 mL at noon"])("does not execute a purported interval across incompatible real endpoints: %s",s=>{
 for(const w of wires(s))expect(measure(w).some(a=>a.length===3)).toBe(false);
});
