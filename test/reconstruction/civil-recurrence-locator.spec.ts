import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:3,durationValue:7,durationUnit:"d" as const};
const wires=(s:string,locale="en")=>{const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);};
it.each([
 ["On alternate days take 2 tablets at noon",8,["01-04T12:00","01-06T12:00","01-08T12:00"]],
 ["Take 1 tablet in the morning on alternate days",4,["01-04T08:00","01-06T08:00","01-08T08:00"]],
 ["Take 1 tablet in the morning and in the evening on alternate days",8,["01-04T08:00","01-04T19:00","01-06T08:00"]],
 ["Take 1 tablet every 3 days at 08:00 and 20:00",6,["01-04T08:00","01-04T20:00","01-07T08:00"]],
 ["Take 2 tablets on every other Tuesday at noon",2,["01-05T12:00","01-19T12:00","02-02T12:00"]],
 ["On alternate Mondays and Fridays take 1 tablet",2,["01-04T00:00","01-08T00:00","01-18T00:00"]],
 ["Take 1 tablet on every other Tuesday and Thursday",2,["01-05T00:00","01-07T00:00","01-19T00:00"]],
 ["Take 1 tablet on every third week",1,["01-04T00:00","01-25T00:00","02-15T00:00"]],
 ["Take 1 tablet on alternate days and take 2 tablets at noon",18,["01-04T00:00","01-04T12:00","01-05T12:00"]]
] as const)("places the original sampled civil nominal without borrowing another dose or date: %s",(s,total,dates)=>{
 const verify=(w:ReturnType<typeof wires>[number])=>{
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
  expect(nextDueDoses(w,q).map(t=>t.slice(5,16))).toEqual(dates);
 };
 for(const w of wires(s)){verify(w);for(const locale of ["en","th"])for(const cold of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))verify(cold);}
});
it.each(["in two days","on alternate hours","on alternate tablets"])("does not convert a delay, elapsed unit or dose noun into recurrent civil days: %s",s=>{
 for(const w of wires("Take 1 tablet "+s))for(const a of importCanonicalCourse(w).stages.flatMap(s=>s.administrations)){
  const r=a.schedule?.recurrence;expect(r?.periodUnit==="d"&&r.period!==undefined&&!r.count).toBe(false);
 }
});

it.each(["On every other Monday or Wednesday, take 2 tablets","Take 2 tablets on every other Monday or Wednesday"])("does not turn the located weekday alternatives into two mandatory visits: %s",s=>{
 const verify=(w:ReturnType<typeof wires>[number])=>{const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.map(m=>m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"],["wed"]]);expect(()=>nextDueDoses(w,q)).toThrow();
  for(const m of rows){const c=m.choice!,times=nextDueDoses(w,{...q,alternativeChoices:{[c.groupId]:c.branchId}});expect(times.map(t=>t.slice(5,10))).toEqual(m.schedule?.recurrence?.dayOfWeek?.[0]==="mon"?["01-04","01-18","02-01"]:["01-06","01-20","02-03"]);}
 };
 for(const w of wires(s)){verify(w);for(const locale of ["en","th"])for(const cold of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))verify(cold);}
});
