import {expect,it} from "vitest";
import {calculateTotalUnits,evaluateMedicationCondition,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const query={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:7,durationUnit:"d" as const,timeZone:"UTC",limit:4,eventClock:{MORN:"07:15"}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w))as typeof w);}
function reopened(src:string,verify:(w:ReturnType<typeof wires>[number])=>void){for(const w of wires(parseSig(src))){verify(w);for(const locale of ["en","th"] as const){
 const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const f of wires(parseSig(label,{locale})))verify(f);}}}
it.each(["Take 2 tablets at 08:00 on Monday and at 20:00 on Friday.","At 08:00 Monday and at 20:00 Friday take 2 tablets.",
 "รับประทาน 2 เม็ด เวลา 08:00 ในวันจันทร์ และ เวลา 20:00 ในวันศุกร์"])("preserves the two authored tuples, not all four day/clock combinations: %s",src=>reopened(src,w=>{
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.map(x=>[x.amounts?.[0]?.quantity?.value,x.choice,x.schedule?.recurrence?.dayOfWeek,x.schedule?.recurrence?.clocks])).toEqual([[2,undefined,["mon"],["08:00:00"]],[2,undefined,["fri"],["20:00:00"]]]);
 expect(nextDueDoses(w,query).filter(t=>t<"2027-01-11").map(t=>t.slice(8,16))).toEqual(["04T08:00","08T20:00"]);expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(4);
}));
it("keeps a Friday hold with Friday's exact clock, never the independent selected Monday event",()=>reopened(
 "Take 1 tablet in the morning on Monday and at 08:00 on Friday. Hold on Friday if pulse <60.",w=>{
 const [a,b]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(a.schedule?.recurrence?.anchors).toEqual(["MORN"]);
 expect(a.conditionTarget).toBeUndefined();expect(b.conditionTarget?.excludedWeekdays).toEqual(["fri"]);expect(b.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
 for(const pulse of [50,61]){const calls=new Set<string>();const opts={...query,evaluateCondition:(c:Parameters<typeof evaluateMedicationCondition>[0],at:string)=>{
  if(at<"2027-01-11")calls.add(at.slice(8,16));return evaluateMedicationCondition(c,{pulse,"ชีพจร":pulse});}};
 expect(nextDueDoses(w,opts).filter(t=>t<"2027-01-11").map(t=>t.slice(8,16))).toEqual(pulse<60?["04T07:15"]:["04T07:15","08T08:00"]);
 expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(pulse<60?1:2);expect([...calls]).toEqual(["08T08:00"]);}
}));
it("preserves multiple obligatory tuples in the SAME alternative against a third tuple",()=>reopened(
 "Take 1 tablet at 08:00 on Monday and at 09:00 on Tuesday or at 20:00 on Friday.",w=>{
 const [a,b,c]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(a.choice!.groupId).toBe(c.choice!.groupId);expect(a.choice!.branchId).toBe(b.choice!.branchId);expect(a.choice!.branchId).not.toBe(c.choice!.branchId);
 expect(()=>nextDueDoses(w,query)).toThrowError(expect.objectContaining({code:"alternative-choice-required"}));
 for(const [choice,slots]of [[a.choice!,["04T08:00","05T09:00"]],[c.choice!,["08T20:00"]]] as const){
 const q={...query,alternativeChoices:{[choice.groupId]:choice.branchId}};expect(nextDueDoses(w,q).filter(t=>t<"2027-01-11").map(t=>t.slice(8,16))).toEqual(slots);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(slots.length);}
}));
