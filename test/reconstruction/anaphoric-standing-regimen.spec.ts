import {it,expect} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,nextDueDoses,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const day="2027-01-04T00:00:00Z",q={orderedAt:day,from:day,timeZone:"UTC",durationUnit:"d" as const,durationValue:2,limit:5,frequencyDefaults:{byCode:{BID:["08:00","20:00"]},byFrequency:{"freq:2/d":["08:00","20:00"]}}};
function carriers(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});expect(p.meta.leftoverText,s).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>JSON.parse(JSON.stringify(v)));}
function paths(s:string,fn:(x:ReturnType<typeof carriers>[number])=>void){for(const x of carriers(s)){fn(x);for(const locale of ["en","th"] as const)for(const y of carriers(formatSig(x,"long",{locale,realizationMode:"normalized"}),locale))fn(y);}}
const due=["04T08","04T20","05T08","05T20"].map(d=>"2027-01-"+d+":00:00+00:00");
it.each([["Give 500 mL over 2 hours, repeat twice daily",2000,2],["Take 2 tablets, repeat twice daily",8,undefined],
 ["ให้ยา 500 มล. โดยให้ยานาน 2 ชั่วโมง, ทำซ้ำวันละ 2 ครั้ง",2000,2]] as const)("an anaphoric cadence schedules the original complete regimen: %s",(s,quantity,hours)=>{
 paths(s,x=>{expect(nextDueDoses(x,{...q,limit:4})).toEqual(due);expect(calculateTotalUnits({...q,dosage:x}).totalUnits).toBe(quantity);
  const a=importCanonicalCourse(x).stages.flatMap(s=>s.administrations).find(a=>a.schedule?.recurrence?.frequency===2)!;
  expect(a.schedule!.recurrence!.occurrenceDuration).toBe(hours);if(hours)expect(a.schedule!.recurrence!.occurrenceDurationUnit).toBe("h");
 });});
it("retains a real first point and its difference from an unplaced dose",()=>{paths("Take 2 tablets now, repeat twice daily",x=>{
 expect(nextDueDoses(x,q)).toEqual(["2027-01-04T00:00:00+00:00",...due]);expect(calculateTotalUnits({...q,dosage:x}).totalUnits).toBe(10);});});
it("does not substitute plain anaphoric cadence for an optional or changed amount",()=>{
 for(const s of ["Give 500 mL over 2 hours, may repeat twice daily","Take 2 tablets, repeat 3 tablets twice daily"]){
  for(const x of carriers(s)){expect(()=>calculateTotalUnits({...q,dosage:x})).toThrowError(expect.objectContaining({code:"timing-required"}));expect(nextDueDoses(x,q)).toEqual([]);}
 }
});
