import {describe,it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,nextDueDosesDetailed,calculateTotalUnits} from "../../src";
const date="2027-01-04T00:00:00Z",query={orderedAt:date,from:date,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:20,eventClock:{CM:"08:12",CV:"18:43",NOON:"12:08"}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
type Wire=ReturnType<typeof wires>[number];
function paths(text:string,check:(w:Wire)=>void,clean=true){
 const p=parseSig(text);for(const source of wires(p)){check(source);for(const locale of ["en","th"] as const){
  const s=formatSig(source,"long",{locale,realizationMode:"normalized"}),cold=parseSig(s,{locale});
  if(clean)expect(cold.meta.leftoverText,s).toBeFalsy();for(const w of wires(cold))check(w);
 }}
}
const input="Take 1 tablet 15 minutes before breakfast and immediately after dinner";
const due=(w:Wire)=>nextDueDosesDetailed(w,query).filter(x=>x.time<"2027-01-11").map(x=>[x.time.slice(8,10),x.time.slice(11,16),x.administration.amounts?.[0].quantity?.value]);
it.each([[" for 3 doses","count"],[" up to 3 doses","countMax"]] as const)("bounds both original differently displaced events with one authored %s", (suffix,field)=>{
 paths(input+suffix,w=>{
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),r=a.map(x=>x.schedule?.recurrence);
  expect(r.map(x=>x?.offset)).toEqual([15,0]);expect(r.map(x=>x?.sharedCount?.[field])).toEqual([3,3]);
  expect(new Set(r.map(x=>x?.sharedCount?.groupId)).size).toBe(1);expect(r.every(x=>x?.sharedCount?.sameAdministration)).toBe(true);
  expect(due(w)).toEqual([["04","07:57",1],["04","18:43",1],["05","07:57",1]]);
  expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(3);
 });
});
it("renders one stated medication, its two measured event offsets and the one real allowance",()=>{
 const q=parseSig(input+" for 3 doses");
 for(const v of wires(q)){
   const en=formatSig(v,"long",{locale:"en",realizationMode:"normalized"}),th=formatSig(v,"long",{locale:"th",realizationMode:"normalized"});
   expect(en.match(/1 tablet/g)).toHaveLength(1);expect(th.match(/1 เม็ด/g)).toHaveLength(1);
   expect(en).toContain("15 minutes before breakfast and immediately after dinner");expect(en).toContain("for 3 doses");
 }
});
it("does not copy the full daily budget to each genuinely enumerated original position",()=>paths(input+" twice daily",w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(a.map(x=>x.schedule?.recurrence?.offset)).toEqual([15,0]);expect(due(w).slice(0,2)).toEqual([["04","07:57",1],["04","18:43",1]]);
 expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(14);
}));
it("retains both relative offsets and a weekly budget for review without turning it into daily visits",()=>paths(input+" three times a week",w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(a.map(x=>x.amounts?.[0]?.quantity?.value)).toEqual([1]);expect(a[0].schedule).toBeUndefined();
 const frames=a[0].syntax?.instructionGraph?.actions??[],times=frames.flatMap(f=>f.args).filter(v=>v.role==="time");
 expect(times.map(t=>t.quantity?.value)).toEqual([15,0]);expect(times.map(t=>t.relation)).toEqual(["before","after"]);
 expect(()=>calculateTotalUnits({...query,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));expect(due(w)).toEqual([]);
}));
it("keeps the real distinction between one administration and independent members sharing an allowance",()=>{
 for(const [prefix,same] of [["One administration schedule:",true],["Shared administration allowance:",false]] as const)
  paths(prefix+" (Take 1 tablet at noon; Take 1 tablet at noon) for 3 doses",w=>{
   expect(due(w).map(x=>x[0])).toEqual(same?["04","05","06"]:["04","04","05"]);
   expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(3);
  });
 paths("Shared administration allowance: (Take 1 tablet at noon; Take 2 tablets at noon) for 3 doses",w=>{
  expect(due(w).map(x=>x[2])).toEqual([1,2,1]);expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(4);
 });
});
it("does not collapse genuinely different drug amounts at the same visit under a contradictory one-administration claim",()=>paths(
 "One administration schedule: (Take 1 tablet at noon; Take 2 tablets at noon) for 3 doses",w=>{
 expect(due(w)).toEqual([]);expect(()=>calculateTotalUnits({...query,dosage:w})).toThrow();
 },false));

it("bounds one clock and one offset Event on the same original held quantity",()=>paths(
 "Take 1 tablet 15 minutes before breakfast and at 20:00 for 3 doses",w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(a.map(x=>[x.schedule?.recurrence?.offset,x.schedule?.recurrence?.clocks?.[0]])).toEqual([[15,undefined],[undefined,"20:00:00"]]);
 expect(due(w)).toEqual([["04","07:57",1],["04","20:00",1],["05","07:57",1]]);
 expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(3);
}));
it("keeps weekday-clock pairs separate while capping their original common administration once",()=>paths(
 "Take 1 tablet at 08:00 on Monday and at 20:00 on Friday for 1 dose",w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),r=a.map(x=>x.schedule?.recurrence);
 expect(r.map(t=>[t?.dayOfWeek,t?.clocks,t?.sharedCount?.count])).toEqual([[["mon"],["08:00:00"],1],[["fri"],["20:00:00"],1]]);
 expect(due(w)).toEqual([["04","08:00",1]]);expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(1);
}));
it("does not turn a weekly event and different weekly clock under a ceiling into one daily cartesian schedule",()=>paths(
 "Take 1 tablet in the morning on Monday and at 08:00 on Friday up to 3 doses",w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),r=a.map(x=>x.schedule?.recurrence);
 expect(r.map(t=>[t?.dayOfWeek,t?.anchors?.[0],t?.clocks?.[0],t?.sharedCount?.countMax])).toEqual([
 [["mon"],"MORN",undefined,3],[["fri"],undefined,"08:00:00",3]]);
 const custom={...query,eventClock:{MORN:"06:17"}};
 expect(nextDueDosesDetailed(w,custom).map(x=>x.time.slice(8,16))).toEqual(["04T06:17","08T08:00","11T06:17"]);
 expect(calculateTotalUnits({...custom,dosage:w}).totalUnits).toBe(2);
}));

it("keeps one original administration when independent event clocks actually coincide, without an authored course cap",()=>paths(input,w=>{
 const oneClock={...query,eventClock:{CM:"18:58",CV:"18:43"}},r=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(r.map(a=>a.schedule?.recurrence?.sharedCount?.sameAdministration)).toEqual([true,true]);
 expect(calculateTotalUnits({...oneClock,dosage:w}).totalUnits).toBe(7);
 expect(nextDueDosesDetailed(w,oneClock).slice(0,2).map(x=>x.time.slice(8,16))).toEqual(["04T18:43","05T18:43"]);
}));

it.each([[1,14],[2,21]] as const)("does not collapse two independent co-timed source prescriptions when the later quantity is %s", (amount,sum)=>paths(
 "Take 1 tablet 15 minutes before breakfast; Take "+amount+" tablets immediately after dinner",w=>{
 const d={...query,eventClock:{CM:"18:58",CV:"18:43"}},m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(m.map(x=>x.schedule?.recurrence?.sharedCount?.sameAdministration)).toEqual([undefined,undefined]);
 expect(nextDueDosesDetailed(w,d).slice(0,2).map(x=>[x.time.slice(8,16),x.administration.amounts?.[0].quantity?.value])).toEqual([["04T18:43",1],["04T18:43",amount]]);
 expect(calculateTotalUnits({...d,dosage:w}).totalUnits).toBe(sum);
}));