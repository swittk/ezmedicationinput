import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
function routes(text:string){
 const raw=parseSig(text),c=raw.meta.canonical.course!;
 return [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))].flatMap(p=>
   [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w))));
}
const instant="2027-01-04T00:00:00Z";
function weekly(w:unknown):number|undefined{return calculateTotalUnits({dosage:w as Parameters<typeof importCanonicalCourse>[0],from:instant,orderedAt:instant,
 durationValue:7,durationUnit:"d",timeZone:"UTC",eventClock:{NOON:"12:00"}}).totalUnits;}
it("authors Then only from a real connective and never makes the nonmedication procedure into a dose or prerequisite stage",()=>{
 for(const [s,side] of [["Wash both eyes; then take 1 tablet at noon.","administrationTarget"],["Take 1 tablet at noon then wash both eyes.","administrationSource"]] as const)
  for(const w of routes(s)){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),g=rows.find(r=>r.syntax?.instructionGraph?.relations?.some(e=>e.kind==="then"&&e[side]))?.syntax?.instructionGraph;
   expect(g?.actions.some(a=>a.predicate.lemma==="wash"&&a.args.some(v=>v.coding?.code==="40638003"))).toBe(true);
   expect(rows.flatMap(r=>r.amounts?.map(d=>d.quantity.value)??[])).toEqual([1]);expect(weekly(w)).toBe(7);
  }
 const p=parseSig("Wash both eyes. Take 1 tablet at noon.").meta.canonical.course!;
 expect(p.stages.flatMap(s=>s.administrations).flatMap(r=>r.syntax?.instructionGraph?.relations??[]).some(e=>e.kind==="then")).toBe(false);
});
