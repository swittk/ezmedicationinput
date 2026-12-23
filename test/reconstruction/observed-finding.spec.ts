import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDosesDetailed} from "../../src";
const from="2027-01-04T00:00:00Z",base={from,orderedAt:from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function all(text:string){
 const first=parseSig(text),c=first.meta.canonical.course!,parsed=[first,...(["en","th"] as const).map(locale=>
   parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))];
 return parsed.flatMap(p=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>structuredClone(w)));
}
it("keeps the comparator, original classified count and its denominator on the finding, never the administration",()=>{
 for(const [source,reasons,conditional] of [
  ["Take 1 tablet every 6 hours if vomiting more than 3 times a day.",["vomiting more than 3 times a day"],true],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้าอาเจียนมากกว่าวันละสามครั้ง.",["อาเจียนมากกว่าวันละสามครั้ง"],true],
  ["Take 1 tablet every 6 hours PRN vomiting 3 times in the past 24 hours.",["vomiting 3 times in the past 24 hours"],false],
  ["Take 1 tablet every 6 hours if vomiting more than 3 times per day or seizures more than 2 episodes per day.",
   ["vomiting more than 3 times per day","seizures more than 2 episodes per day"],true]
 ] as const)for(const dosage of all(source)){
   const row=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
   expect(row.asNeeded).toBe(true);expect(row.amounts?.[0].quantity.value).toBe(1);
   expect(row.predicate).toBeUndefined();expect(row.syntax?.prn?.reasons?.map(r=>r.text)).toEqual(reasons);
   expect(row.syntax?.prn?.reasons?.map(r=>!!r.predicate)).toEqual(reasons.map(()=>conditional));expect(row.syntax?.prn?.reasons?.map(r=>r.coding)).toEqual(reasons.map(()=>undefined));
   expect(row.schedule?.recurrence).toMatchObject({period:6,periodUnit:"h"});expect(row.schedule?.recurrence?.countMax).toBeUndefined();
   expect(calculateTotalUnits({...base,dosage})).toMatchObject({totalUnits:28,quantityKind:"maximum"});
   expect(nextDueDosesDetailed(dosage,{...base,limit:4}).map(v=>v.time.slice(11,16))).toEqual(["00:00","06:00","12:00","18:00"]);
 }
});
it("retains a separately selected positive medication without exporting the other medication's reason or period",()=>{
 const m="Take 1 tablet every 6 hours if vomiting more than 3 times a day",other="Take 2 tablets at noon";
 for(const text of [m+". "+other+".",other+". "+m+"."])for(const w of all(text)){
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const indicated=rows.find(r=>r.amounts?.[0].quantity.value===1)!,independent=rows.find(r=>r.amounts?.[0].quantity.value===2)!;
  expect(indicated.asNeeded).toBe(true);expect(indicated.schedule?.recurrence?.period).toBe(6);
  expect(independent.asNeeded).not.toBe(true);expect(independent.syntax?.prn?.enabled).not.toBe(true);
  expect(independent.schedule?.recurrence?.anchors).toContain("NOON");
 }
});
