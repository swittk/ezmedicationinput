import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDosesDetailed,calculateTotalUnits} from "../../src";
const op={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",durationValue:21,durationUnit:"d" as const,timeZone:"UTC",limit:64,eventClock:{MORN:"07:15",EVE:"18:45"}};
function wires(s:string,locale:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
function reopen(s:string,locale:string,check:(w:ReturnType<typeof wires>[number])=>void){for(const w of wires(s,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}}
it.each([["1 tab morning 1 tab evening for 2 weeks","en"],["1 เม็ดตอนเช้า 1 เม็ดตอนเย็น เป็นเวลา 2 สัปดาห์","th"]])("closes two genuinely positioned original amounts under a shared final course: %s",(s,l)=>{
 reopen(s,l,w=>{
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(a.map(m=>m.amounts?.[0].quantity?.value)).toEqual([1,1]);expect(a.map(m=>m.schedule?.recurrence?.anchors)).toEqual([["MORN"],["EVE"]]);
  expect(a.map(m=>{const v=m.schedule?.recurrence?.courseLength;return [v?.value,v?.code??v?.unit]})).toEqual([[2,"wk"],[2,"wk"]]);
  expect(calculateTotalUnits({...op,dosage:w}).totalUnits).toBe(28);
  const due=nextDueDosesDetailed(w,op);expect(due).toHaveLength(28);expect(due[0].time.slice(0,16)).toBe("2027-01-04T07:15");expect(due[27].time.slice(0,16)).toBe("2027-01-17T18:45");
 });
});
it.each([
 ["1 tablet at 07:00. 2 tablets at 20:00 for 2 days",undefined,2],
 ["1 tablet at 07:00 2 capsules at 20:00 for 2 days",undefined,2],
 ["1 tablet at 07:00 for 3 days 2 tablets at 20:00 for 2 days",3,2],
 ["Take 1 tablet at 07:00 take 2 tablets at 20:00 for 2 days",undefined,2]
] as const)("a distinct stated course, form, sentence or new finite medication stays independent: %s",(s,first,last)=>{
 reopen(s,"en",w=>{const a=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);expect(a.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([1,2]);
  expect(a.map(m=>m.schedule?.recurrence?.courseLength?.value)).toEqual([first,last]);expect(a.map(m=>m.schedule?.recurrence?.clocks)).toEqual([["07:00:00"],["20:00:00"]]);});
});
it.each(["1 tablet 2 tablets at noon","1 bottle at 07:00 2 tablets at 20:00","1 tablet at 07:00 2 at 20:00","Take 1 tablet every 6 hours 2 tablets at 20:00"])("does not assume an unmarked conjunct without two actual situated measures: %s",s=>{
 for(const w of wires(s,"en"))expect(importCanonicalCourse(w).stages.flatMap(t=>t.administrations).filter(m=>m.amounts?.length).length).toBeLessThan(2);
});

it.each(["Take 1 tablet at 08:00 (1 tablet at 08:00).","(Take 1 tablet at 08:00) 1 tablet at 08:00."])("does not turn a parenthesized restatement into an extra unmarked administration: %s",raw=>{
 for(const w of wires(raw,"en"))expect(importCanonicalCourse(w).stages.flatMap(t=>t.administrations).filter(m=>m.amounts?.length).length).toBeLessThan(2);
});
it("can still coordinate inside a real pair, and an overt conjunction can select a paired operand",()=>{
 for(const s of ["(1 tablet at 08:00 2 tablets at 20:00)","1 tablet at 08:00 and (2 tablets at 20:00)"]){
  for(const w of wires(s,"en"))expect(importCanonicalCourse(w).stages.flatMap(t=>t.administrations).map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([1,2]);
 }
});
