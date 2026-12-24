import {expect,it} from "vitest";
import {calculateTotalUnits,FhirPeriodUnit,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const q={orderedAt:"2027-01-01T00:00:00Z",from:"2027-01-01T00:00:00Z",timeZone:"UTC",durationUnit:FhirPeriodUnit.Day,durationValue:5,
 config:{frequencyDefaults:{byFrequency:{"freq:2/d":["10:00","14:00"]},byCode:{BID:["09:00","17:00"]}}}};
function wires(s:string){const p=parseSig(s);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
it.each([
 ["twice daily at the same times",["07:30","21:30"],false],
 ["three times daily at the same times",[],true],
 ["twice daily at 11:00 and 16:00",["11:00","16:00"],false],
 ["twice daily",[],false],
] as const)("uses the other option's positions only for an explicit compatible anaphor: %s",(ending,expected,open)=>{
 const s="Take 3 capsules at 11:00 daily for 2 days. Take 1 tablet at 07:30 and 21:30 for 3 days, or 2 tablets "+ending;
 const originals=wires(s),labels=new Set(originals.flatMap(w=>["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))));
 for(const dosage of [...originals,...[...labels].flatMap(wires)]){
  const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations).filter(m=>m.amounts?.length);
  expect(rows.map(m=>[m.amounts?.[0]?.quantity.value,m.amounts?.[0]?.quantity.unit])).toEqual([[3,"cap"],[1,"tab"],[2,"tab"]]);
  expect(rows[0].choice).toBeUndefined();expect(rows[0].schedule?.recurrence?.clocks).toEqual(["11:00:00"]);
  expect(rows[1].choice?.groupId).toBe(rows[2].choice?.groupId);expect(rows[1].choice?.branchId).not.toBe(rows[2].choice?.branchId);
  expect(rows[1].schedule?.recurrence?.clocks).toEqual(["07:30:00","21:30:00"]);expect(rows[2].schedule?.recurrence?.clocks?.map(c=>c.slice(0,5))??[]).toEqual(expected);
  expect(!!rows[2].provisionalSchedule).toBe(open);
  const c=rows[2].choice!,chosen={...q,alternativeChoices:{[c.groupId]:c.branchId}};
  expect(()=>calculateTotalUnits({dosage,...chosen})).toThrow(expect.objectContaining({code:open?"timing-required":"incompatible-dose-units"}));
  if(!open && expected.length>0)expect(nextDueDosesDetailed(dosage,{...chosen,limit:6}).filter(v=>v.administration.amounts?.[0]?.quantity.value===2).map(v=>v.time.slice(11,16)).slice(0,2)).toEqual(expected);
 }
});
