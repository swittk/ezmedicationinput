import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDoses} from "../../src";
const from="2027-01-04T00:00:00Z",q={from,orderedAt:from,timeZone:"UTC",limit:2,evaluateCondition:()=>true};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
it.each(["you have Koryl","Koryl occurs"])("the known dose still owns the unresolved condition across fresh normalized R5: %s",unknown=>{
 const check=(w:ReturnType<typeof wires>[number])=>{const a=importCanonicalCourse(w).stages[0].administrations[0];
 expect(a.amounts?.[0]?.quantity?.value).toBe(1);expect(a.syntax?.instructionGraph?.opaqueSpans?.some(x=>x.administrationModifier==="adjacent"&&x.text.includes("Koryl"))).toBe(true);
 expect(nextDueDoses(w,q)).toEqual([]);};
 for(const x of wires(parseSig("Take 1 tablet if "+unknown+"."))){check(x);for(const locale of ["en","th"]){const label=formatSig(x,"long",{locale,realizationMode:"normalized"});for(const w of wires(parseSig(label,{locale})))check(w);}}
});
it("does not assign the first unknown condition to an independently timed next prescription",()=>{
 for(const x of wires(parseSig("Take 1 tablet if Koryl occurs. Take 2 tablets at bedtime.")))for(const locale of ["en","th"]){
 const label=formatSig(x,"long",{locale,realizationMode:"normalized"});for(const w of [x,...wires(parseSig(label,{locale}))]){
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(rows.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([1,2]);
 expect(nextDueDoses(w,q).map(v=>v.slice(11,16))).toEqual(["22:00","22:00"]);}}
});

it("an edited detached R5 amount does not restore the stale value or move the unresolved qualification to the next medication",()=>{
 const edited=structuredClone(parseSig("Take 1 tablet if Koryl occurs. Take 2 tablets at bedtime.").fhir);
 edited[0].doseAndRate![0].doseQuantity!.value=3;
 for(const locale of ["en","th"])for(const w of wires(parseSig(formatSig(edited,"long",{locale,realizationMode:"normalized"}),{locale}))){
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(a.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([3,2]);expect(a[0].syntax?.instructionGraph?.opaqueSpans?.[0].administrationModifier).toBe("adjacent");
 expect(nextDueDoses(w,q).map(v=>v.slice(11,16))).toEqual(["22:00","22:00"]);
 }
});
