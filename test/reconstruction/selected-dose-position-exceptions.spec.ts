import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const from="2027-01-04T00:00:00Z";
const query={from,orderedAt:from,timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:6};
const base="Take 1 tablet at 8 AM, noon and 8 PM daily",both="except the dose at 8 AM and 8 PM";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
function everyView(source:string,check:(wire:ReturnType<typeof wires>[number],label:string)=>void){
 const labels=new Set<string>();
 for(const w of wires(parseSig(source))){check(w,source);for(const locale of ["en","th"]as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(labels.has(label))continue;labels.add(label);
  for(const v of wires(parseSig(label,{locale})))check(v,label);
 }}
}
it.each([[base+", "+both,["12:00"]],["At 8 AM, noon and 8 PM take 1 tablet daily, "+both,["12:00"]],[base+" "+both,["12:00"]],[base+" except the dose at noon",["08:00","20:00"]],
 ["รับประทาน 1 เม็ด ทุกวัน เวลา 08:00, ตอนเที่ยง และเวลา 20:00 ยกเว้นขนาดยาเวลา 08:00 และเวลา 20:00",["12:00"]]]as const)
 ("subtracts only named clock/event positions from the original regimen: %s",(source,remaining)=>everyView(source,(w,label)=>{
  const meds=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(meds.map(a=>a.amounts[0].quantity),label).toMatchObject([{value:1,unit:"tab"}]);
  if(remaining.length===1){expect(meds[0].schedule?.recurrence?.anchors,label).toEqual(["NOON"]);
   expect(nextDueDosesDetailed(w,{...query,eventClock:{NOON:"12:37"},limit:1})[0].time.slice(11,16),label).toBe("12:37");
  }
  expect(calculateTotalUnits({...query,dosage:w}).totalUnits,label).toBe(2*remaining.length);
  expect(nextDueDosesDetailed(w,query).map(x=>x.time.slice(11,16)),label).toEqual(Array.from({length:6},(_,i)=>remaining[i%remaining.length]));
 }));
it.each([false,true])("does not suppress a separately prescribed medication at the identical clock, reversed=%s",reverse=>{
 const a=base+", "+both,b="Take 2 capsules at 8 AM";everyView(reverse?b+". "+a:a+". "+b,(w,label)=>{
  const due=nextDueDosesDetailed(w,query).map(x=>[x.time.slice(11,16),x.administration.amounts?.[0].quantity.unit,x.administration.amounts?.[0].quantity.value]);
  expect(due,label).toEqual(Array.from({length:6},(_,i)=>i%2?["12:00","tab",1]:["08:00","cap",2]));
 });
});
it.each([base+", except the dose at 15:00",base+", except the dose at 12:00",base+", except the dose at 8 AM or 8 PM",
 "Take 1 tablet at 8 AM and 8 PM daily, "+both,"Take 1 tablet three times daily at 8 AM, noon and 8 PM, "+both])
 ("preserves the amount without assigning a replacement visit for an unresolved selector: %s",source=>everyView(source,(w,label)=>{
  const meds=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(meds.map(a=>a.amounts[0].quantity),label).toMatchObject([{value:1,unit:"tab"}]);
  expect(nextDueDosesDetailed(w,query),label).toEqual([]);
  expect(formatSig(w,"long",{locale:"en",realizationMode:"normalized"}),label).toContain("except");
 }));
it("keeps a separately prescribed matching clock even if the first prescription’s exception cannot resolve",()=>everyView(
 base+", except the dose at 15:00. Take 2 capsules at 15:00.",(w,label)=>{
  const meds=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(meds.map(a=>a.amounts[0].quantity),label).toMatchObject([{value:1,unit:"tab"},{value:2,unit:"cap"}]);
  expect(nextDueDosesDetailed(w,query).map(x=>[x.time.slice(11,16),x.administration.amounts?.[0].quantity.unit]),label)
   .toEqual(Array.from({length:6},()=>["15:00","cap"]));
 }));
it.each([", "," "])("a genuine calendar exception after the same list does not remove its clocks: %s",punct=>everyView(base+punct+"except Monday",(w,label)=>{
 const due=nextDueDosesDetailed(w,query).map(x=>x.time.slice(0,16));
 expect(due.slice(0,3),label).toEqual(["2027-01-05T08:00","2027-01-05T12:00","2027-01-05T20:00"]);
 expect(calculateTotalUnits({...query,dosage:w}).totalUnits,label).toBe(3);
}));
