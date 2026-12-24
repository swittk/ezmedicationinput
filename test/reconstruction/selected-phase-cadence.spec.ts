import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDoses,calculateTotalUnits} from "../../src";
const opt={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:14,durationUnit:"d" as const,limit:3};
function four(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});expect(p.meta.leftoverText,s).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
it.each([
 ["Instill 1 drop OD QID x 1 week then BID x 1 week",42,[4,2],"right"],
 ["Instill 1 drop OS four times daily for 5 days, then twice daily for 3 days",26,[4,2],"left"],
 ["1 drop OD q2h x7d then QID",112,[1,4],"right"],
 ["Take 2 tablets twice daily for 2 days then daily for 3 days",14,[2,1],null],
] as const)("the overt step carries the unique original physical amount and site, never prior cadence/course: %s",(s,total,visits,site)=>{
 const check=(w:any)=>{const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  expect(rows.flatMap(x=>x.amounts?.map(q=>q.quantity.value)??[])).toEqual(site?[1,1]:[2,2]);
  expect(rows.map(x=>x.schedule?.recurrence?.frequency??1)).toEqual(visits);
  if(site)for(const x of rows)expect(x.target?.coding?.[0]?.display?.toLowerCase()).toContain(site);
  expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(total);
  expect(nextDueDoses(w,opt)).not.toHaveLength(0);};
 for(const w of four(s)){const d=JSON.parse(JSON.stringify(w));check(d);for(const l of ["en","th"] as const)for(const c of four(formatSig(d,"long",{locale:l,realizationMode:"normalized"}),l))check(c);}
});
it.each([
 "Infuse 3 mg/hour then twice daily", "Take 2 tablets as needed for pain then twice daily",
 "Take 1 tablet at noon or 2 tablets at bedtime then twice daily",
 "Wash the wound then twice daily","Do not take 3 tablets then twice daily",
 "Take 2 tablets at noon; twice daily","Take 2 tablets at noon then for 3 days",
])("a mere neighboring cap, timing or ambiguous/qualified source cannot lend an amount: %s",s=>{
 const p=parseSig(s),rows=p.meta.canonical.course!.stages.flatMap(x=>x.administrations);
 expect(rows.filter(x=>x.amounts?.some(v=>v.quantity.value)&&x.schedule?.recurrence?.frequency===2)).toEqual([]);
});
it("a separately authored quantity is not overwritten by the prior source",()=>{
 const w=four("Take 2 tablets twice daily for 2 days then take 1 tablet daily for 3 days")[0];
 expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(11);
});