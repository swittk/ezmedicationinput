import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDosesDetailed} from "../../src";
const from="2027-01-04T23:00:00Z",q={from,orderedAt:from,timeZone:"UTC",durationValue:10,durationUnit:"d" as const,limit:20,eventClock:{MORN:"07:13",HS:"21:24"}};
function views(s:string,check:(c:ReturnType<typeof importCanonicalCourse>,v:any)=>void){
 const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>JSON.parse(JSON.stringify(v)));
 for(const v of wires(parseSig(s))){check(importCanonicalCourse(v),v);for(const locale of ["en","th"] as const){
  const label=formatSig(v,"long",{locale,realizationMode:"normalized"}),p=parseSig(label,{locale});
  expect(p.meta.leftoverText,label).toBeFalsy();for(const x of wires(p))check(importCanonicalCourse(x),x);
 }}
}
const visits=(v:any)=>nextDueDosesDetailed(v,q).map(d=>[d.time.slice(8,16),d.administration.amounts?.[0]?.quantity?.value]);
it.each([
 ["at 06:00 the next morning","06:00"],["the following morning at 06:00","06:00"],["the next morning","07:13"]
])("bases %s on the end of the genuinely occupied prior course",(phrase,hour)=>{
 views("Take 1 tablet daily for 5 days then take 2 tablets "+phrase,(c,v)=>{
 expect(c.stages[1].start?.anchor).toBe("previous-phase-next-day");
 expect(visits(v)).toEqual([["05T09:00",1],["06T09:00",1],["07T09:00",1],["08T09:00",1],["09T09:00",1],["10T"+hour,2]]);
 expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(7);
 });
});
it.each(["then","and"])("an explicit %s cannot attach next day to the order timestamp",(link)=>{
 views("Take 1 tablet at 22:30 "+link+" take 2 tablets the next day at 09:30 and at bedtime",(c,v)=>{
 expect(c.stages[1].start?.anchor).toBe("previous-phase-next-day");expect(visits(v)).toEqual([["05T22:30",1],["06T09:30",2],["06T21:24",2]]);
 expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(5);
 });
});
it("a reviewed previous-day boundary with no predecessor retains the separate measured drug but cannot execute",()=>{
 views("Take 2 tablets the next morning",(c,v)=>{expect(c.stages[0].start?.anchor).toBe("previous-phase-next-day");
 expect(c.stages[0].administrations[0].amounts?.[0]?.quantity?.value).toBe(2);
 expect(()=>nextDueDosesDetailed(v,q)).toThrow(/preced|prior/i);expect(()=>calculateTotalUnits({...q,dosage:v})).toThrow();
 });
});
it("does not complete an unbounded prior regimen to feed a following-day reference",()=>{
 views("Take 1 tablet daily then take 2 tablets the next morning",(c,v)=>{expect(c.stages[1].start?.anchor).toBe("previous-phase-next-day");
 expect(visits(v).every(x=>x[1]===1)).toBe(true);expect(visits(v).length).toBeGreaterThan(0);
 });
});
it("ordinary independent conjuncts still share a stage, without inventing a next-day transition",()=>{
 views("Take 1 tablet at 08:00 and take 2 tablets at 20:00",(c,v)=>{expect(c.stages.length).toBe(1);expect(visits(v).slice(0,2)).toEqual([["05T08:00",1],["05T20:00",2]]);});
});
it("closes the two introductory civil appointments before the next actual morning",()=>{
 views("Take 1 tablet at 08:00 and 2 tablets at 22:00, then take 3 tablets at 06:00 the next morning",(_c,v)=>{
  for(const [start,want] of [["00:00",[[4,8,1],[4,22,2],[5,6,3]]],["09:00",[[4,22,2],[5,6,3]]],["23:00",[[5,6,3]]]] as const){
   const time="2027-01-04T"+start+":00Z",actual=nextDueDosesDetailed(v,{...q,orderedAt:time,from:time}).map(d=>[+d.time.slice(8,10),+d.time.slice(11,13),d.administration.amounts?.[0]?.quantity?.value]);
   expect(actual).toEqual(want);expect(calculateTotalUnits({...q,orderedAt:time,from:time,dosage:v}).totalUnits).toBe(want.reduce((n,d)=>n+d[2],0));
  }
 });
});
it("keeps two genuine following-day visits together without spreading the 15:00 dose to later days",()=>{
 views("Take 1 tablet daily for 5 doses then take 2 tablets at 06:00 the next day and 3 tablets at 15:00",(_c,v)=>{
  expect(visits(v).filter(x=>x[1]!==1)).toEqual([["10T06:00",2],["10T15:00",3]]);
  expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(10);
 });
});
it("limits the predecessor to the right-eye course, never the separately dosed left eye",()=>{
 views("1 drop OD daily for 5 doses then 2 drops OD at 06:00 the next day; 1 drop OS BID",(c,v)=>{
  const a=c.stages.flatMap(s=>s.administrations),successor=a.find(m=>m.amounts?.[0]?.quantity?.value===2);
  expect(successor?.phasePredecessors).toEqual([a[0].sourceMember]);expect(a[2].phasePredecessors?.length??0).toBe(0);
  const due=nextDueDosesDetailed(v,{...q,limit:40});
  expect(due.filter(d=>d.administration.amounts?.[0]?.quantity?.value===2).map(d=>d.time.slice(8,16))).toEqual(["10T06:00"]);
  expect(due.filter(d=>d.time.slice(8,16)==="05T08:00"||d.time.slice(8,16)==="10T20:00")).toHaveLength(2);
 });
});
it.each([
 ["Take 1 tablet at 22:00, then 2 at 06:00 the next morning","tab",true],
 ["1 capsule at 22:00 then 2 at 06:00 the next morning","cap",false],
 ["กิน 1 เม็ด เวลา 22:00 แล้ว 2 เวลา 06:00 ในวันถัดไป","tab",true]
])("uses the preceding actual presentation, not its amount or time: %s",(s,unit,headed)=>{
 views(String(s),(c,v)=>{
  const ms=c.stages.flatMap(stage=>stage.administrations);
  expect(ms.map(m=>[m.amounts[0]?.quantity?.value,m.amounts[0]?.quantity?.unit])).toEqual([[1,unit],[2,unit]]);
  expect(ms.map(m=>!!m.method?.coding?.length)).toEqual([headed,headed]);
  expect(visits(v)).toEqual([["05T22:00",1],["06T06:00",2]]);
  expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(3);
 });
});
it("preserves completion of an explicitly counted first course when the next quantity omits its form",()=>{
 views("Take 1 tablet daily at 22:00 for 3 doses then 2 at 06:00 the next morning",(_c,v)=>{
  expect(visits(v)).toEqual([["05T22:00",1],["06T22:00",1],["07T22:00",1],["08T06:00",2]]);
  expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(5);
 });
});
it("does not invent completion of an every-two-day regimen to activate the elided following dose",()=>{
 views("Take 1 tablet every 2 days at 22:00 then 2 at 06:00 the next morning",(c,v)=>{
  expect(c.stages[1].administrations[0].amounts[0]?.quantity).toMatchObject({value:2,unit:"tab"});
  const d=visits(v);expect(d.length).toBeGreaterThan(1);expect(d.every(x=>x[1]===1)).toBe(true);
 });
});
it("an independently stated formulation on the second visit is never overwritten",()=>{
 views("Take 1 tablet at 22:00 then 2 capsules at 06:00 the next morning",(c,v)=>{
  expect(c.stages.flatMap(s=>s.administrations).map(m=>m.amounts[0].quantity?.unit)).toEqual(["tab","cap"]);
  expect(visits(v)).toEqual([["05T22:00",1],["06T06:00",2]]);expect(()=>calculateTotalUnits({...q,dosage:v})).toThrow();
 });
});
it.each(["Take 1 tablet then 12 pm","Take 1 tablet then 5/10/2026 at 06:00","Mix 1 sachet then 2 at 06:00 the next morning",
 "Hold 1 tablet then 2 at 06:00 the next morning","Take 1 tablet then 2 days","Take 1 tablet at 22:00. Then 2 at 06:00 the next morning",
 "Take 1 tablet or 2 capsules at 22:00 then 3 at 06:00 the next morning"])(
 "does not infer an administration across an unmatched or protected operand: %s",s=>{
 const p=parseSig(s);
 for(const v of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  expect(importCanonicalCourse(v).stages.flatMap(s=>s.administrations).flatMap(m=>m.amounts??[]).map(a=>a?.quantity?.value).filter(x=>typeof x==="number"&&x>1)).toEqual([]);
 }
});
it.each([true,false])("a separate fully measured noon prescription cannot lend its capsule to the linked tablet, either order (%s)",first=>{
 const linked="Take 1 tablet at 22:00, then 2 at 06:00 the next morning",separate="Take 3 capsules at noon";
 views(first?separate+". "+linked:linked+". "+separate,(_c,v)=>{
  const d=nextDueDosesDetailed(v,{...q,limit:7}).map(x=>[x.time.slice(8,16),x.administration.amounts[0].quantity?.value,x.administration.amounts[0].quantity?.unit]);
  expect(d.slice(0,4)).toEqual([["05T12:00",3,"cap"],["05T22:00",1,"tab"],["06T06:00",2,"tab"],["06T12:00",3,"cap"]]);
  expect(d.slice(4).every(x=>x[1]===3&&x[2]==="cap")).toBe(true);
 });
});
