import {describe,expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDoses,calculateTotalUnits,FhirPeriodUnit} from "../../src";
const start="2027-01-04T00:00:00Z";
const q={orderedAt:start,from:start,timeZone:"UTC",durationValue:7,durationUnit:FhirPeriodUnit.Day};
const prior="Take 1 tablet at 08:00 and 21:00. ",band=" from 8 pm to 10 pm on Friday.";
function views(s:string){
 const through=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,structuredClone(p.fhir),structuredClone(p.fhirNext),structuredClone(toFhirR5Dosages(p.fhirNext))];
 const original=through(parseSig(s)),labels=new Set(original.flatMap(w=>(["en","th"] as const).map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))));
 return [...original,...[...labels].flatMap(s=>through(parseSig(s)))];
}
describe("a specifically measured prohibition qualifies only its selected recipient",()=>{
 it.each(["Do not take","Must not take","May not take"])("selects the directed prohibition %s without scheduling either endpoint",op=>{
  for(const w of views(prior+op+" 1 tablet"+band)){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   expect(rows.flatMap(r=>r.amounts??[])).toMatchObject([{quantity:{value:1,unit:"tab"}}]);
   expect(rows.find(r=>r.amounts?.length)?.conditionTarget).toMatchObject({dose:{value:1,unit:"tab"},excludedWeekdays:["fri"],clockWindow:{start:"20:00:00",end:"22:00:00"}});
   const dates=nextDueDoses(w,{...q,limit:14});
   expect(dates).toContain("2027-01-08T08:00:00+00:00");
   expect(dates).not.toContain("2027-01-08T21:00:00+00:00");
   expect(dates).toContain("2027-01-09T21:00:00+00:00");
   expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(13);
  }
 });
 it.each(["Do not take 2 tablets","Do not give 1 tablet","Do not take 1 capsule","Might not take 1 tablet","Need not take 1 tablet"])("does not suspend the standing dose for %s",op=>{
  for(const w of views(prior+op+band)){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   expect(rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).some(a=>a.polarity==="negate")).toBe(true);
   expect(rows.find(r=>r.amounts?.length)?.conditionTarget).toBeUndefined();
   expect(nextDueDoses(w,{...q,limit:14})).toContain("2027-01-08T21:00:00+00:00");
   expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(14);
  }
 });
 it("retains the separate noon dose and its own amount on every reopening",()=>{
  for(const w of views("Take 1 tablet at 08:00 and 21:00 and take 2 tablets at noon. Do not take 1 tablet"+band)){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
   expect(rows.map(r=>r.amounts![0].quantity?.value)).toEqual([1,2]);
   expect(rows[0].conditionTarget?.dose?.value).toBe(1);
   expect(rows[1].conditionTarget).toBeUndefined();
   expect(nextDueDoses(w,{...q,limit:21})).toContain("2027-01-08T12:00:00+00:00");
   expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(27);
  }
 });
 it("matches actual convertible units without changing either original amount",()=>{
  for(const w of views("Take 1000 mg at 21:00. Do not take 1 gram"+band)){
   const r=importCanonicalCourse(w).stages[0].administrations[0];
   expect(r.amounts?.[0].quantity).toMatchObject({value:1000,unit:"mg"});
   expect(r.conditionTarget?.dose).toMatchObject({value:1,unit:"g"});
   expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(6000);
  }
 });
});
