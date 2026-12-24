import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDoses,evaluateMedicationCondition,calculateTotalUnits} from "../../src";
import type {MedicationCondition} from "../../src/types";
const from="2027-01-04T00:00:00Z";
function wire(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
type Wire=ReturnType<typeof wire>[number];
function detached(s:string,check:(w:Wire)=>void){for(const w of wire(s)){check(w);for(const locale of ["en","th"])for(const z of wire(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(z);}}
function states(c:MedicationCondition):Extract<MedicationCondition,{kind:"state"}>[]{
 return c.kind==="state"?[c]:c.kind==="all"||c.kind==="any"?c.conditions.flatMap(states):c.kind==="not"?states(c.condition):[];
}
function visits(w:Wire,test:(c:Extract<MedicationCondition,{kind:"state"}>)=>boolean){
 return nextDueDoses(w,{from,orderedAt:from,timeZone:"UTC",limit:1,evaluateCondition:c=>evaluateMedicationCondition(c,Object.fromEntries(states(c).map(v=>[v.name,test(v)])))});
}
const amount=(w:Wire)=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(a=>a.amounts?.some(d=>d.quantity?.value===1));
const graded=(c:Extract<MedicationCondition,{kind:"state"}>)=>!!c.wording?.components?.some(x=>x.role==="qualifier");
it.each([["you have severe pain","22253000",""],["you develop severe vomiting","422400008",""],["severe pain persists","22253000","persists"]])("preserves degree on the finite clinical subject and never executes for an ordinary symptom: %s",(phrase,code,aspect)=>detached("Take 1 tablet at noon if "+phrase+".",w=>{
 const a=amount(w);expect(a?.asNeeded).not.toBe(true);const c=states(a!.predicate!)[0];expect(c.finding?.code).toBe(code);expect(graded(c)).toBe(true);expect(c.wording?.aspect??"").toBe(aspect);
 expect(visits(w,x=>!graded(x))).toEqual([]);expect(visits(w,x=>graded(x)&&(x.wording?.aspect??"")===aspect)[0]?.slice(11,16)).toBe("12:00");
}));
it("shared persistence keeps the degree only on the first original finding, and remains conditional on both",()=>detached("If severe pain and itching persist, take 1 tablet at noon.",w=>{
 const p=amount(w)!.predicate!;expect(p.kind).toBe("all");expect(states(p).map(x=>[x.finding?.code,graded(x),x.wording?.aspect])).toEqual([["22253000",true,"persists"],["418363000",false,"persists"]]);expect(visits(w,x=>graded(x))).toEqual([]);expect(visits(w,x=>x.wording?.aspect==="persists")[0]?.slice(11,16)).toBe("12:00");
}));
it("leaves an unrecognized local qualifier unresolved rather than giving the known fragment authority",()=>detached("Take 1 tablet at noon if you have severe pain in the left knee.",w=>{
 expect(nextDueDoses(w,{from,orderedAt:from,timeZone:"UTC",limit:1,evaluateCondition:()=>true})).toEqual([]);
}));
it("a temporal conjunction can govern an actual graded finding, not a second source of PRN",()=>detached("Take 1 tablet at noon when you have severe pain.",w=>{
 const a=amount(w)!;expect(a.asNeeded).not.toBe(true);expect(states(a.predicate!).map(c=>[c.finding?.code,graded(c)])).toEqual([["22253000",true]]);
 expect(visits(w,x=>!graded(x))).toEqual([]);expect(visits(w,graded)[0]?.slice(11,16)).toBe("12:00");
}));
it("does not trade an explicit medication Need for its WHEN guard or lose a genuine onset",()=>{
 detached("Take 1 tablet at noon as needed when fever develops.",w=>{const a=amount(w)!;expect(a.asNeeded).toBe(true);expect(states(a.predicate!)[0].finding?.code).toBe("386661006");expect(visits(w,()=>false)).toEqual([]);expect(calculateTotalUnits({dosage:w,from,orderedAt:from,timeZone:"UTC",durationValue:1,durationUnit:"d",evaluateCondition:()=>true})).toMatchObject({totalUnits:1,quantityKind:"maximum"});});
 detached("Take 1 tablet when headache starts.",w=>{const a=amount(w)!;expect(a.asNeeded).toBe(true);expect(a.syntax?.prn?.reasons?.[0]).toMatchObject({triggerPhase:"onset",coding:{code:"25064002"}});});
});
it("does not donate a negative WHEN to the independent noon tablet",()=>detached("Do not take 3 tablets when dizzy. Take 1 tablet at noon.",w=>{
 const a=amount(w)!;expect(a.predicate).toBeUndefined();expect(visits(w,()=>false)[0]?.slice(11,16)).toBe("12:00");
 const graphs=importCanonicalCourse(w).stages.flatMap(s=>s.administrations.map(m=>m.syntax?.instructionGraph));
 expect(graphs.some(g=>g?.relations?.some(r=>r.kind==="if"&&r.condition&&"role" in r.condition&&r.condition.coding?.code==="404640003"&&g.actions[r.toActionIndex!]?.polarity==="negate"))).toBe(true);
}));
it("an unknown WHEN is not a license for a known clock",()=>detached("Take 1 tablet at noon when blorz.",w=>{
 expect(nextDueDoses(w,{from,orderedAt:from,timeZone:"UTC",limit:1,evaluateCondition:()=>true})).toEqual([]);
}));
it("predicative rather than attributive severity has the same owning headache, not bare headache",()=>detached("Take 1 tablet at noon if the headache is severe.",w=>{
 const a=amount(w)!,c=states(a.predicate!)[0];expect(c.finding?.code).toBe("25064002");expect(graded(c)).toBe(true);
 expect(visits(w,x=>!graded(x))).toEqual([]);expect(visits(w,graded)[0]?.slice(11,16)).toBe("12:00");
}));
it.each([["you have no fever","386661006"],["there is no pain","22253000"],["you are not dizzy","404640003"]])("a present-tense lead keeps its own negative finding, never an affirmative prerequisite: %s",(source,code)=>detached("Take 1 tablet at noon if "+source+".",w=>{
 const c=states(amount(w)!.predicate!)[0];expect(c.finding?.code).toBe(code);expect(c.expected).toBe(false);
 expect(visits(w,()=>true)).toEqual([]);expect(visits(w,()=>false)[0]?.slice(11,16)).toBe("12:00");
}));
it("a matched degree never releases medicine through an unassessed further qualification",()=>detached("Take 1 tablet at noon if headache is severe enough to prevent eating.",w=>{
 expect(nextDueDoses(w,{from,orderedAt:from,timeZone:"UTC",limit:1,evaluateCondition:()=>true})).toEqual([]);
}));
