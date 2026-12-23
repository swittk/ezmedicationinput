import {expect,it} from "vitest";import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:49,durationUnit:"d" as const,limit:8};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
const six=(days:number[])=>days.map(d=>Date.UTC(2027,0,d,12));
it.each([
 {s:"Take 1 tablet at noon starting 10 January 2027 for 1 day. Repeat this schedule every 10 days for 2 cycles.",days:[10,20]},
 {s:"Take 1 tablet at noon starting 10 January 2027 for 3 days. Repeat this schedule every 10 days for 1 cycle.",days:[10,11,12]},
 {s:"Take 1 tablet at noon starting 10 January 2027 for 1 day then stop for 9 days and repeat for 4 cycles",days:[10,20,30,40]}])("honors the real absolute start separately from the order date: $s",({s,days})=>{
 const check=(w:any)=>{expect(nextDueDoses(w,env).map(Date.parse)).toEqual(six(days));expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(days.length);};
 for(const w of wires(parseSig(s))){check(w);for(const locale of ["en","th"] as const){
 const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const z of wires(parseSig(label,{locale})))check(z);}}
});
it.each(["at noon starting 10 January 2027 for 3 days","twice daily starting 10 January 2027 for 1 day"])("does not treat the first dated window as all subsequent cycles: %s",when=>{
 const p=parseSig("Take 1 tablet "+when+". Repeat this schedule every 10 days for 2 cycles.");
 const check=(w:any)=>{const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations)[0];expect(m.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});
 expect(()=>nextDueDoses(w,env)).toThrow(/unsupported-anchored-cycle-window/);expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow(/unsupported-anchored-cycle-window/);};
 for(const w of wires(p)){check(w);for(const locale of ["en","th"] as const){
 const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const z of wires(parseSig(label,{locale})))check(z);}}
});
it("keeps local source authority separate from edited dosage and cycle facts in detached R6 and rebuilt R5",()=>{
 const original="Take 1 tablet at noon starting 10 January 2027 for 3 days. Repeat this schedule every 10 days for 2 cycles.";
 const fresh=()=>JSON.parse(JSON.stringify(parseSig(original).fhirNext));
 const option={locale:"en" as const,realizationMode:"normalized" as const};
 const updated=fresh(),row=updated.step[0].component[0];row.doseAndRate[0].doseQuantity.value=2;
 for(const carrier of [updated,toFhirR5Dosages(updated)]){const label=formatSig(carrier,"long",option);expect(label).toMatch(/2 tablets/i);
  expect(label).toContain("for 3 days");expect(label).not.toMatch(/1 tablet\b/);expect(()=>nextDueDoses(carrier,env)).toThrow(/unsupported-anchored-cycle-window/);}
 for(const [name,field,value] of [["cycles","valueInteger",4],["periodDays","valueInteger",21],["reason","valueCode","still-unresolved"],["source","valueString","Take nine tablets now"]] as const){
  const edited=fresh(),r=edited.step[0].component[0],mod=r.modifierExtension.find((v:any)=>v.url.endsWith("medication-cycle-day-eligibility"));
  mod.extension.find((c:any)=>c.url===name)[field]=value;
  for(const carrier of [edited,toFhirR5Dosages(edited)]){
   const label=formatSig(carrier,"long",option),a=importCanonicalCourse(carrier).stages[0].administrations[0];
   expect(label).not.toContain("for 3 days");expect(label).not.toContain("Take nine tablets now");expect(label).toContain("Unresolved cycle timing");
   if(name==="cycles")expect(a.cycleDays!.cycles).toBe(4);
   if(name==="source")expect(a.cycleDays!.sourceText).toBe(value);
   expect(()=>nextDueDoses(carrier,env)).toThrow();
  }
 }
});
