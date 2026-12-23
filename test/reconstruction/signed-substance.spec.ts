import {it,expect} from "vitest";
import {AdviceArgumentRole,parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDoses,toFhirR5Dosages} from "../../src";
const start="2027-01-04T00:00:00Z",query={from:start,orderedAt:start,timeZone:"UTC",durationUnit:"d" as const,durationValue:7};
function wires(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>structuredClone(x));}
it.each([["No alcohol. Take 1 tablet at noon.",7,"alcohol"],["Take 2 tablets at noon. No alcoholic drinks.",14,"alcohol"],
 ["No water. Take 2 tablets at noon.",14,"water"],["No alc.",0,"alcohol"],["Avoid alcohol. Take 1 tablet at noon.",7,"alcohol"]])(
 "grounds a noun warning in a real substance without inheriting its neighbor's dose: %s",(s,n,id)=>{
 for(const raw of wires(s as string))for(const locale of ["en","th"] as const){
  const label=formatSig(raw,"long",{locale,realizationMode:"normalized"});if(locale==="th")expect(label).toMatch(/[ก-๛]/u);
  for(const w of [raw,...wires(label,locale)]){const a=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
   const frame=a.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma==="avoid"||f.predicate.lemma==="drink"&&f.polarity==="negate");
   expect(frame,l(s,label)).toBeDefined();expect(frame?.args.some(x=>x.role==="substance"&&(x.conceptId===id||id==="alcohol"&&x.conceptId==="alcoholic-beverage")),l(s,label)).toBe(true);
   if(id==="alcohol")expect(a.flatMap(r=>r.additionalInstructions??[]).some(i=>i.coding?.some(c=>c.code==="419822006")),label).toBe(true);
   expect(calculateTotalUnits({...query,dosage:w}).totalUnits,label).toBe(n);
   if(n)expect(nextDueDoses(w,{...query,limit:2,eventClock:{NOON:"12:00"}}).map(v=>v.slice(0,16)),label).toEqual(["2027-01-04T12:00","2027-01-05T12:00"]);
  }
 }
});
function l(s:unknown,label:string){return s+" => "+label;}
it("does not invent an ingestion or withhold a medication when the nominal is unknown or overridden to a non-Substance",()=>{
 for(const s of ["No Zorbix.","No caffeine.","No 4 tablets.","Do not Zorbix."]){const p=parseSig(s);expect(p.meta.canonical.course!.stages.flatMap(st=>st.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(f=>f.predicate.lemma==="drink"&&f.polarity==="negate")).toBe(false);}
 for(const key of ["alc","alcohol"]){const p=parseSig("No "+key+".",{instructionConceptMap:{[key]:{code:"unrelated",role:AdviceArgumentRole.Object,display:"custom equipment"}}});expect(p.meta.canonical.course!.stages.flatMap(st=>st.administrations).some(a=>a.additionalInstructions?.some(i=>i.coding?.some(c=>c.code==="419822006")))).toBe(false);}
});
