import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDosesDetailed,toFhirR5Dosages} from "../../src";
const opts={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:7};
function wires(s:string,locale:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
it.each([
 ["Take 1 tablet on Monday and 2 tablets on the other days","en",[1,2,2,2,2,2,2]],
 ["กิน 1 เม็ดวันจันทร์ และ 2 เม็ดวันอื่น","th",[1,2,2,2,2,2,2]],
 ["Take 1 capsule on weekends and 2 capsules on the remaining days","en",[2,2,2,2,2,1,1]],
 ["Take 1 tablet Monday through Wednesday and 2 tablets at 20:00 on other days","en",[1,1,1,2,2,2,2]],
 ["Take 1 tablet Monday through Sunday and 2 tablets at 20:00 on other days","en",[1,1,1,1,1,1,1]],
 ["Take 1 tablet Monday and Tuesday and 2 tablets on other days","en",[1,1,2,2,2,2,2]],
 ["Take 1 tablet on every weekday and 2 tablets on other days","en",[1,1,1,1,1,2,2]]
] as const)("takes the complement of its own measured weekday operand only: %s",(s,locale,weekly)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const ms=importCanonicalCourse(w).stages.flatMap(p=>p.administrations);
  expect(ms.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([1,2]);
  const due=nextDueDosesDetailed(w,opts);
  expect(due.map(d=>d.time.slice(0,10))).toEqual(weekly.map((_,i)=>"2027-01-"+String(i+4).padStart(2,"0")));
  expect(due.map(d=>d.administration.amounts?.[0]?.quantity?.value)).toEqual(weekly);
  expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(weekly.reduce((n,x)=>n+x,0));
 };
 for(const w of wires(s,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
it.each(["Take 1 tablet at noon and 2 tablets on the other days","Take 1 tablet on 5 January 2027 and 2 tablets on the other days","Take 1 tablet on Monday or 2 tablets on the other days","Take 1 tablet on Monday. Then 2 tablets on the other days"])("does not infer a weekday partition over an unrelated domain: %s",s=>{
 for(const w of wires(s,"en"))expect(importCanonicalCourse(w).stages.flatMap(x=>x.administrations)
   .some(m=>m.amounts?.[0]?.quantity?.value===2&&!!m.schedule?.recurrence?.dayOfWeek)).toBe(false);
});
it("every other day retains its authored two-day interval rather than taking the complement",()=>{
 for(const w of wires("Take 1 tablet Monday and 2 tablets every other day","en")){
  const r=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  expect(r[1].schedule?.recurrence).toMatchObject({period:2,periodUnit:"d"});expect(r[1].schedule?.recurrence?.dayOfWeek).toBeUndefined();
 }
});

it.each([
 ["Take 1 tablet on Monday and 2 on the other days at 20:00","en"],
 ["Take 1 tablet on Monday and 2 at 20:00 on the other days","en"],
 ["Take 1 tablet on Monday and 2 tablets on other days at 20:00","en"],
 ["กิน 1 เม็ดวันจันทร์ และ 2 เวลา 20:00 วันอื่น","th"]
])("the locally prescribed clock belongs to the second amount even when its original form is elided: %s",(s,locale)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const due=nextDueDosesDetailed(w,opts);
  expect(due.map(d=>[d.administration.amounts?.[0]?.quantity?.value,d.administration.amounts?.[0]?.quantity?.unit,d.time.slice(11,16)])).toEqual([[1,"tab","00:00"],...Array.from({length:6},()=>[2,"tab","20:00"])]);
 };
 for(const w of wires(s,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
it.each(["2 tablets on the other days at 20:00","Take 1 tablet on Monday. Then 2 on other days at 20:00","Take 1 tablet on Monday or 2 on the other days at 20:00"])("does not publish an independently executable unresolved other-days nominal: %s",s=>{
 for(const w of wires(s,"en"))expect(nextDueDosesDetailed(w,opts).some(d=>d.administration.amounts?.[0]?.quantity?.value===2)).toBe(false);
});

it.each([
 ["Take 1 tablet Monday, 2 on Tuesday and 3 on other days","en","tab","00:00","00:00"],
 ["Take 1 tablet on Monday and 2 capsules at 08:00 Tuesday and 3 on other days at 20:00","en","cap","08:00","20:00"],
 ["กิน 1 เม็ดวันจันทร์ และ 2 เม็ดวันอังคาร และ 3 วันอื่น","th","tab","00:00","00:00"]
])("resolves the selected partition of several original prescriptions, never losing a separately stated formulation: %s",(s,locale,other,t2,t3)=>{
 const check=(d:ReturnType<typeof wires>[number])=>{
  const due=nextDueDosesDetailed(d,opts);
  expect(due.map(v=>[v.time.slice(8,10),v.time.slice(11,16),v.administration.amounts?.[0]?.quantity?.value,v.administration.amounts?.[0]?.quantity?.unit])).toEqual([
    ["04","00:00",1,"tab"],["05",t2,2,other],...["06","07","08","09","10"].map(x=>[x,t3,3,other])]);
 };
 for(const w of wires(s,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
it("does not re-use an earlier tablet across a differently dimensioned original nearer recipient",()=>{
 for(const w of wires("Take 1 tablet on Monday, 2 mL on Tuesday and 3 on other days","en"))expect(nextDueDosesDetailed(w,opts).some(v=>v.administration.amounts?.[0]?.quantity?.value===3)).toBe(false);
});

it.each([
 ["Take 1 tablet on Monday Wednesday Friday on other days take half a tablet","en"],
 ["Take 1 tablet on Monday Wednesday Friday and on the other days take half a tablet","en"],
 ["กินยา 1 เม็ด วันจันทร์ พุธ ศุกร์ และวันอื่นกินครึ่งเม็ด","th"],
 ["กินยา 1 เม็ด วันจันทร์ พุธ ศุกร์ วันอื่นกินครึ่งเม็ด","th"]
])("a genuine new prescriptive head consumes its own overt fronted relative, even without a separate coordinator: %s",(raw,locale)=>{
 const expected=[1,0.5,1,0.5,1,0.5,0.5];
 const check=(w:ReturnType<typeof wires>[number])=>{expect(nextDueDosesDetailed(w,opts).map(d=>d.administration.amounts?.[0]?.quantity?.value)).toEqual(expected);};
 for(const w of wires(raw,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
it("a separately headed prescription's own clock remains on its side of the weekday contrast",()=>{
 const raw="Take 1 tablet at 08:00 on Monday and take 2 tablets at 20:00 on all remaining days";
 const check=(w:ReturnType<typeof wires>[number])=>expect(nextDueDosesDetailed(w,opts).map(d=>[d.administration.amounts?.[0]?.quantity?.value,d.time.slice(11,16)])).toEqual([[1,"08:00"],...Array.from({length:6},()=>[2,"20:00"])]);
 for(const w of wires(raw,"en")){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});

it.each([
 ["Take 1 tablet every other day and take 2 tablets at 20:00 on the other days.","en"],
 ["On other days take 2 tablets at 20:00 and take 1 tablet every other day.","en"],
 ["Take 2 tablets at 20:00 on the other days and take 1 tablet every other day.","en"],
 ["Take 1 tablet every other day. On other days take 2 tablets at 20:00.","en"],
 ["Take 2 tablets at 20:00 on the other days. Take 1 tablet every other day.","en"],
 ["Take 1 tablet every other day. Take 2 tablets at 20:00 on the other days.","en"],
 ["กิน 1 เม็ด ทุก 2 วัน. วันอื่นกิน 2 เม็ด เวลา 20:00.","th"]
])("a locally complete but ungrounded calendar does not erase or borrow from an independent interval: %s",(raw,locale)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
   const ms=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   const real=ms.find(m=>m.amounts?.[0]?.quantity?.value===1)!,pending=ms.find(m=>m.amounts?.[0]?.quantity?.value===2)!;
   expect(real.schedule?.recurrence).toMatchObject({period:2,periodUnit:"d"});expect(real.provisionalSchedule).toBeUndefined();
   expect(pending.schedule).toBeUndefined();expect(pending.provisionalSchedule?.recurrence?.clocks).toContain("20:00:00");
   expect(pending.syntax?.instructionGraph?.opaqueSpans?.filter(x=>x.administrationModifier==="adjacent").map(x=>x.text).join(" ")).toMatch(/(?:other days|วันอื่น)/i);
   expect(real.syntax?.instructionGraph?.opaqueSpans??[]).toHaveLength(0);
   const due=nextDueDosesDetailed(w,{...opts,limit:4});
   expect(due.map(x=>[x.administration.amounts?.[0]?.quantity?.value,x.time.slice(8,10)])).toEqual([[1,"04"],[1,"06"],[1,"08"],[1,"10"]]);
 };
 for(const w of wires(raw,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
it("an ungrounded but explicit positive preserves its own declared quantity without producing a visit",()=>{
 for(const w of wires("On other days take 2 capsules at 20:00.","en")){
   const p=importCanonicalCourse(w).stages.flatMap(s=>s.administrations)[0];
   expect(p.amounts?.[0]?.quantity).toMatchObject({value:2,unit:"cap"});expect(p.schedule).toBeUndefined();
   expect(p.syntax?.instructionGraph?.opaqueSpans?.map(x=>x.text)).toEqual(["On other days"]);expect(nextDueDosesDetailed(w,opts)).toHaveLength(0);
 }
});

it.each([
 ["Take 1 tablet on Monday or Wednesday and 0.5 tablet on other days.","en"],
 ["Take 1 tablet on Monday or Wednesday and on other days take 0.5 tablet.","en"],
 ["กิน 1 เม็ด วันจันทร์หรือวันพุธ และ 0.5 เม็ด วันอื่น","th"]
])("an independently conjoined pending prescription does not supplement the two eligible weekday alternatives: %s",(raw,locale)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const rows=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);
  expect(rows.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([1,1,0.5]);
  const [a,b,c]=rows;
  expect([a.schedule?.recurrence?.dayOfWeek,b.schedule?.recurrence?.dayOfWeek]).toEqual([["mon"],["wed"]]);
  expect(a.choice!.groupId).toBe(b.choice!.groupId);expect(a.choice!.branchId).not.toBe(b.choice!.branchId);
  expect(c.choice).toBeUndefined();expect(c.schedule).toBeUndefined();
  expect(c.syntax?.instructionGraph?.opaqueSpans?.filter(x=>x.administrationModifier==="adjacent").map(x=>x.text).join(" ")).toMatch(/(?:other days|วันอื่น)/i);
  for(const [arm,day] of [[a,"04"],[b,"06"]] as const){
   const options={...opts,alternativeChoices:{[arm.choice!.groupId]:arm.choice!.branchId}};
   const due=nextDueDosesDetailed(w,options);
   expect(due[0].time.slice(0,10)).toBe("2027-01-"+day);
   expect(due.every(d=>d.administration.amounts?.[0]?.quantity?.value===1)).toBe(true);
   expect(due.filter(d=>d.time<"2027-01-11")).toHaveLength(1);
  }
 };
 for(const w of wires(raw,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}
});
