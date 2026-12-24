import {expect,it} from "vitest";
import {calculateTotalUnits,FhirPeriodUnit,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
import {tokenize} from "../../src/parser";
const order="2026-01-01T18:00:00Z",settings={from:order,orderedAt:order,timeZone:"UTC",durationValue:10,durationUnit:FhirPeriodUnit.Day,limit:50};
function wires(s:string,locale="en"){const p=parseSig(s,{locale});return [p.meta.canonical!.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function every(s:string,verify:(w:ReturnType<typeof wires>[number])=>void){for(const w of wires(s)){
 verify(w);for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const v of wires(label,locale))verify(v);}
}}
it("retains the order's clock instead of treating its opening as local midnight",()=>{
 every("From 12 hours after treatment start until 30 hours after treatment start: Take 1 tablet at noon.",w=>{
  expect(nextDueDosesDetailed(w,settings).map(d=>d.time.slice(0,16))).toEqual(["2026-01-02T12:00"]);
 });
});
it("does not extend a local window over the independently stated next sentence",()=>{
 every("From treatment start until 2 days after treatment start: Take 1 tablet at noon. Take 2 tablets at bedtime.",w=>{
   const d=nextDueDosesDetailed(w,settings).filter(x=>Date.parse(x.time)<Date.parse(order)+10*86400000);expect(d.filter(t=>t.administration.amounts?.[0]?.quantity?.value===1)).toHaveLength(2);
   expect(d.filter(t=>t.administration.amounts?.[0]?.quantity?.value===2)).toHaveLength(10);
   expect(calculateTotalUnits({...settings,dosage:w}).totalUnits).toBe(22);
 });
});
it("a distinct inner course can narrow but never widen the outer range",()=>{
 for(const w of wires("From treatment start until 7 days after treatment start: Take 1 tablet at noon from 3 days after treatment start.")){
  expect(nextDueDosesDetailed(w,settings).map(d=>d.time.slice(0,16))).toEqual([5,6,7,8].map(n=>"2026-01-0"+n+"T12:00"));
 }
 every("From treatment start until 7 days after treatment start: Take 1 tablet at noon for 2 days.",w=>{
  expect(nextDueDosesDetailed(w,settings)).toHaveLength(2);
 });
});
it("a stated group choice never turns both alternatives into jointly scheduled drugs",()=>{
 every("From treatment start until 7 days after treatment start: Choose one: (Take 1 tablet at noon) or (Take 2 tablets at bedtime).",w=>{
  const ms=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(ms.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([1,2]);
  expect(()=>nextDueDosesDetailed(w,settings)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
  for(const m of ms){const ch=m.choice!;expect(calculateTotalUnits({...settings,dosage:w,alternativeChoices:{[ch.groupId]:ch.branchId}}).totalUnits).toBe(7*m.amounts![0].quantity!.value!);}
 });
});
it.each(["14","21","๑๔","๒๑"])("does not split an original Thai attached numeral %s into separate counts",n=>{
 const s="จนถึง"+n+" วัน",t=tokenize(s,{locale:"th"});
 expect(t.some(x=>x.sourceText===n&&x.sourceStart===5&&x.sourceEnd===s.indexOf(" "))).toBe(true);
});
it('starts each semicolon-separated section after its own original heading, not a prior one',()=>{
 every('From treatment start until 2 days after treatment start: Take 1 tablet at 08:00; Take 2 tablets at 20:00; From 2 days after treatment start until 4 days after treatment start: Take 3 tablets at noon; Take 4 tablets at bedtime.',w=>{
  const due=nextDueDosesDetailed(w,settings);expect(due.map(x=>x.administration.amounts?.[0]?.quantity?.value).sort()).toEqual([1,1,2,2,3,3,4,4]);
  expect(calculateTotalUnits({...settings,dosage:w}).totalUnits).toBe(20);
 });
});
