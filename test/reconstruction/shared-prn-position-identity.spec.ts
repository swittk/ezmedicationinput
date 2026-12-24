import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";

const at="2027-01-04T00:00:00Z",q={orderedAt:at,from:at,timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2,eventClock:{CM:"08:00",CV:"07:45"}};
const statement="Take 1 tablet 15 minutes before breakfast and immediately after dinner as needed";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));
function paths(text:string,check:(w:ReturnType<typeof wires>[number])=>void){
 const seen=new Set<string>();
 for(const w of wires(parseSig(text))){
  check(w);
  for(const locale of ["en","th"] as const){
   const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(seen.has(locale+label))continue;seen.add(locale+label);
   for(const detached of wires(parseSig(label,{locale})))check(detached);
  }
 }
}
it.each([false,true])("preserves one shared PRN appointment at coincident patient meal times (coded indication %s)",reason=>{
 paths(statement+(reason?" for pain":""),w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),a=rows.map(m=>m.schedule?.recurrence);
  expect(a.map(r=>[r?.anchors,r?.offset])).toEqual([[["ACM"],15],[["PCV"],0]]);
  expect(rows.map(m=>m.asNeeded)).toEqual([true,true]);
  expect(rows.map(m=>m.syntax?.prn?.reason?.coding?.code)).toEqual(reason?["22253000","22253000"]:[undefined,undefined]);
  expect(a.every(r=>r?.sharedCount?.sameAdministration)).toBe(true);
  expect(a[0]!.sharedCount!.groupId).toBe(a[1]!.sharedCount!.groupId);
  expect(nextDueDosesDetailed(w,q).map(d=>[d.time.slice(0,16),d.asNeeded])).toEqual([["2027-01-04T07:45",true],["2027-01-05T07:45",true]]);
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:2,quantityKind:"maximum"});
  expect(calculateTotalUnits({...q,dosage:w,eventClock:{CM:"08:00",CV:"18:00"}})).toMatchObject({totalUnits:4,quantityKind:"maximum"});
 });
});
it("keeps independent equal PRN administrations distinct even if the patient's meal times coincide",()=>{
 paths("Take 1 tablet 15 minutes before breakfast as needed for pain. Take 1 tablet immediately after dinner as needed for pain.",w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(rows.map(m=>m.syntax?.prn?.reason?.coding?.code)).toEqual(["22253000","22253000"]);
  expect(rows.some(m=>m.schedule?.recurrence?.sharedCount?.sameAdministration)).toBe(false);
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:4,quantityKind:"maximum"});
 });
});
it.each(["different-eligibility","different-reason"])("does not publish the first arm's PRN over an edited sibling with %s",edit=>{
 const course=structuredClone(parseSig(statement+" for pain").meta.canonical.course!),right=course.stages[0].administrations[1];
 if(edit==="different-eligibility")right.asNeeded=false;
 else right.syntax!.prn=structuredClone(parseSig("Take 1 tablet as needed for itching").meta.canonical.course!.stages[0].administrations[0].syntax!.prn);
 for(const locale of ["en","th"] as const){
  const label=formatSig(course,"long",{locale,realizationMode:"normalized"});
  for(const w of wires(parseSig(label,{locale}))){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   expect(rows.map(m=>!!m.asNeeded)).toEqual([true,edit==="different-reason"]);
   expect(rows.map(m=>m.syntax?.prn?.reason?.coding?.code)).toEqual(["22253000",edit==="different-reason"?"418363000":undefined]);
  }
 }
});
