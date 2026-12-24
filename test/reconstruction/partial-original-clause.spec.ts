import {describe,expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,nextDueDoses,nextDueDosesDetailed,calculateTotalUnits} from "../../src";
const opt={orderedAt:"2027-01-04T00:00Z",from:"2027-01-04T00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:4};
function wires(text:string,locale:"en"|"th"="en"){const p=parseSig(text,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
function views(text:string,check:(w:any)=>void,sourceLocale:"en"|"th"="en"){for(const raw of wires(text,sourceLocale)){
 const d=JSON.parse(JSON.stringify(raw)); check(d);
 for(const locale of ["en","th"] as const) for(const w of wires(formatSig(d,"long",{locale,realizationMode:"normalized"}),locale))check(w);
}}
function retained(w:any,value:number,frequency:number,wording:string,review:boolean){
 const medicines=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
 expect(medicines).toHaveLength(1);const m=medicines[0];expect(m.amounts![0].quantity.value).toBe(value);
 expect(m.syntax?.instructionGraph?.opaqueSpans?.some(s=>s.text.toLowerCase()===wording.toLowerCase())).toBe(true);
 if(review){expect(m.schedule).toBeUndefined();expect(m.provisionalSchedule?.recurrence?.frequency).toBe(frequency);expect(nextDueDoses(w,opt)).toEqual([]);expect(()=>calculateTotalUnits({...opt,dosage:w})).toThrow();}
 else {expect(m.schedule?.recurrence?.frequency).toBe(frequency);expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(value*frequency*2);}
}
describe("local residual remains attached without a second parse",()=>{
 it.each(["Take 1 tablet twice daily thanks","Take 1 tablet twice daily. Thanks.","Take 1 tablet twice daily, thanks"])("registered nonclinical closing preserves execution and exact residual: %s",t=>views(t,w=>retained(w,1,2,"thanks",false)));
 it.each([
 ["Take 1 tablet twice daily glorp",1,2,"glorp"],
 ["Take 1 tablet twice daily if blorz",1,2,"if blorz"],
 ["Take 1 tablet twice daily, hold if blorz",1,2,"hold if blorz"],
 ["Take 1 tablet twice daily, maximum when blorz",1,2,"maximum when blorz"],
 ["5 ml tid, do not take until blorz, discard after 14 days",5,3,"do not take until blorz, discard after 14 days"]
 ] as const)("preserves original facts but no visit while local scope is unresolved: %s",(text,v,k,s)=>views(text,w=>retained(w,v,k,s,true)));
 it.each([
  ["Take 1 tablet at noon unless.","unless"],["Take 1 tablet q6h when","when"],
  ["1 tab PO when","when"],["รับประทาน 1 เม็ด เมื่อ","เมื่อ"]
 ])("keeps the preceding true amount but cannot fill an unfinished governor: %s",(text,operator)=>views(text,w=>{
  const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(m.map(a=>a.amounts![0].quantity.value)).toEqual([1]);expect(m[0].predicate).toBeUndefined();
  expect(m[0].schedule).toBeUndefined();expect(m[0].syntax?.instructionGraph?.opaqueSpans?.some(s=>s.text===operator)).toBe(true);
  expect(nextDueDoses(w,opt)).toEqual([]);expect(()=>calculateTotalUnits({...opt,dosage:w})).toThrow();
 }));
 it.each(["If.","When.", "Unless."])("a fronted bare governor cannot release a later timed medicine: %s",op=>views(op+" Take 2 tablets at bedtime.",w=>{
  expect(nextDueDosesDetailed(w,opt)).toEqual([]);expect(()=>calculateTotalUnits({...opt,dosage:w})).toThrow();
 }));
 it.each([
  ["If you develop severe Koryl, take 1 tablet at noon. Take 2 tablets at bedtime.","If you develop severe Koryl"],
  ["Take 2 tablets at bedtime; If severe Koryl develops take 1 tablet at noon.","If severe Koryl develops"],
  ["If Koryl develops, take 1 tablet at noon; Take 2 tablets at bedtime.","If Koryl develops"],
  ["Take 1 tablet at noon ถ้ามีอาการวูบรุนแรง. Take 2 tablets at bedtime.","ถ้ามีอาการวูบรุนแรง"],
  ["ถ้าเกิดอาการวูบรุนแรง กิน 1 เม็ด ตอนเที่ยง. Take 2 tablets at bedtime.","ถ้าเกิดอาการวูบรุนแรง"]
 ])("a finite unassessed condition retains its own provisional amount without blocking an independent dose: %s",(s,original)=>views(s,w=>{
  const ms=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(m=>m.amounts?.length);
  expect(ms.map(m=>m.amounts![0].quantity.value).sort()).toEqual([1,2]);
  const m=ms.find(m=>m.amounts![0].quantity.value===1)!;
  expect(m.schedule).toBeUndefined();expect(m.asNeeded===true).toBe(false);expect(m.predicate).toBeUndefined();
  expect(m.provisionalSchedule?.recurrence?.anchors).toEqual(["NOON"]);
  expect(m.syntax?.instructionGraph?.opaqueSpans?.some(x=>x.text===original)).toBe(true);
  expect(nextDueDosesDetailed(w,{...opt,evaluateCondition:()=>true,limit:2}).map(d=>[d.time.slice(11,16),d.administration.amounts?.[0]?.quantity.value])).toEqual([["22:00",2],["22:00",2]]);
 },s.startsWith("ถ้า")?"th":"en"));
 it.each(["If blorz. Take 1 tablet at noon.","If blorz may take 3 tablets at noon.","If Koryl develops; take 1 tablet at noon."])("neither a bare unknown nor an intervening hard stop supplies a consequent: %s",s=>views(s,w=>{
  expect(nextDueDosesDetailed(w,{...opt,evaluateCondition:()=>true})).toEqual([]);
 }));
 it("an unfinished postposed governor does not consume the dose of a separate complete sentence",()=>views("Take 1 tablet at noon unless. Take 2 tablets at bedtime.",w=>{
  const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(m.map(a=>a.amounts![0].quantity.value)).toEqual([1,2]);expect(m[0].schedule).toBeUndefined();
  expect(m[0].provisionalSchedule?.recurrence?.anchors).toEqual(["NOON"]);expect(m[1].provisionalSchedule).toBeUndefined();
  expect(nextDueDosesDetailed(w,{...opt,limit:2}).map(d=>[d.time,d.administration.amounts?.[0]?.quantity?.value])).toEqual([["2027-01-04T22:00:00+00:00",2],["2027-01-05T22:00:00+00:00",2]]);
 }));
 it.each([
 ["Take 1 tablet every 6 hours as needed for ",true],["1 tab po PRN for",true],
 ["Apply 1 patch as needed for ",true],["Take 1 tablet at noon for.",false]
 ] as const)("a missing purpose neither fills its own reason nor changes the original need: %s",(text,prn)=>views(text,w=>{
  const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(m.map(a=>a.amounts![0].quantity.value)).toEqual([1]);expect(m[0].asNeeded===true).toBe(prn);
  expect(m[0].predicate).toBeUndefined();expect(m[0].syntax?.prn?.reasons?.length??0).toBe(0);
  expect(m[0].syntax?.instructionGraph?.opaqueSpans?.some(s=>s.text==="for")).toBe(true);
  expect(nextDueDoses(w,opt)).toEqual([]);expect(()=>calculateTotalUnits({...opt,dosage:w})).toThrow();
 }));
 it("the unfinished purpose and stated Need stay together before a separately complete prescription",()=>views("Take 1 tablet q6h as needed for. Take 2 tablets at bedtime.",w=>{
  const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(m.map(a=>[a.amounts![0].quantity.value,a.asNeeded===true])).toEqual([[1,true],[2,false]]);
  expect(m[0].schedule).toBeUndefined();expect(m[0].provisionalSchedule?.recurrence).toMatchObject({period:6,periodUnit:"h"});
  expect(nextDueDosesDetailed(w,{...opt,limit:2}).map(d=>[d.time.slice(11,16),d.administration.amounts?.[0]?.quantity?.value])).toEqual([["22:00",2],["22:00",2]]);
 }));
 it("normalizes current amount, not stale wording, without losing the local qualifier",()=>{
 const p=parseSig("Take 1 tablet twice daily, hold if blorz"),d=JSON.parse(JSON.stringify(p.fhir));d[0].doseAndRate[0].doseQuantity.value=3;
 for(const l of ["en","th"] as const)for(const w of wires(formatSig(d,"long",{locale:l,realizationMode:"normalized"}),l))retained(w,3,2,"hold if blorz",true);
 });
 it("complete clinical readings outrank any opaque closing over the same original interval",()=>{
 views("Take 1 tablet twice daily, take 2 tablets at noon",w=>{
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.map(a=>a.amounts?.[0]?.quantity.value)).toEqual([1,2]);expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(8);
 });
 });
 it("attaches unresolved wording only to its actual terminal administration, never all earlier prescriptions",()=>{
 views("Take 1 tablet at noon. Take 2 tablets twice daily, hold if blorz.",w=>{
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.map(a=>a.amounts?.[0]?.quantity.value)).toEqual([1,2]);
 expect(m[0].schedule?.recurrence?.anchors).toEqual(["NOON"]);expect(m[0].provisionalSchedule).toBeUndefined();
 expect(m[1].schedule).toBeUndefined();expect(m[1].provisionalSchedule?.recurrence?.frequency).toBe(2);
 expect(m[1].syntax?.instructionGraph?.opaqueSpans?.[0]?.text).toBe("hold if blorz");
 });
 });

 it.each([".",";"])("keeps unknown local wording on the first administration and the independently authored next dose after %s",stop=>{
  const opportunities=(w:any)=>nextDueDosesDetailed(w,{...opt,limit:2}).map(d=>[d.time,d.administration.amounts?.[0]?.quantity?.value]);
  const standalone=wires("Take 2 tablets at noon.")[0],noon=opportunities(standalone);
  expect(noon).toEqual([["2027-01-04T12:00:00+00:00",2],["2027-01-05T12:00:00+00:00",2]]);
  expect(calculateTotalUnits({...opt,dosage:standalone}).totalUnits).toBe(4);
  views("Take 1 tablet twice daily glorp"+stop+" Take 2 tablets at noon.",w=>{
   expect(opportunities(w)).toEqual(noon);
   expect(()=>calculateTotalUnits({...opt,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
   const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.map(a=>a.amounts?.[0]?.quantity.value)).toEqual([1,2]);
   expect(m[0].schedule).toBeUndefined();expect(m[0].provisionalSchedule?.recurrence?.frequency).toBe(2);
   expect(m[0].syntax?.instructionGraph?.opaqueSpans?.some(x=>x.text==="glorp")).toBe(true);
   expect(m[1].schedule?.recurrence?.anchors).toEqual(["NOON"]);expect(m[1].provisionalSchedule).toBeUndefined();
  })
 });
 it.each(["blorz","Zorbix develops","you have Zorbix","Zorbix persists"])("preserves the unknown predicate %s on its dose without swallowing a new measured sentence",reason=>{
  views("Take 1 tablet at noon if "+reason+". Take 2 tablets at 08:00.",w=>{
   const meds=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   expect(meds.map(a=>a.amounts?.[0]?.quantity.value)).toEqual([1,2]);expect(meds[0].schedule).toBeUndefined();
   expect(meds[0].provisionalSchedule?.recurrence?.anchors).toEqual(["NOON"]);
   expect(meds[0].syntax?.instructionGraph?.opaqueSpans?.some(x=>x.text==="if "+reason)).toBe(true);
   expect(meds[0].predicate).toBeUndefined();
   expect(nextDueDosesDetailed(w,{...opt,limit:2}).map(x=>[x.time,x.administration.amounts?.[0]?.quantity.value])).toEqual([["2027-01-04T08:00:00+00:00",2],["2027-01-05T08:00:00+00:00",2]]);
   expect(()=>calculateTotalUnits({...opt,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
  })
 });
 it("renders edited current amounts on either side without executing the unknown predicate",()=>{
  const p=parseSig("Take 1 tablet at noon if blorz. Take 2 tablets at 08:00."),r5=JSON.parse(JSON.stringify(p.fhir)),r6=JSON.parse(JSON.stringify(p.fhirNext));
  for(const members of [r5,r6.step[0].component]){members[0].doseAndRate[0].doseQuantity.value=3;members[1].doseAndRate[0].doseQuantity.value=4;}
  for(const w of [r5,r6])for(const locale of ["en","th"] as const)for(const v of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale)){
   expect(importCanonicalCourse(v).stages.flatMap(s=>s.administrations).map(a=>a.amounts?.[0]?.quantity.value)).toEqual([3,4]);
   expect(nextDueDosesDetailed(v,{...opt,limit:2}).map(x=>x.administration.amounts?.[0]?.quantity.value)).toEqual([4,4]);
  }
 });
 it("keeps two separately licensed neutral closings with their own prescriptions",()=>{
  views("Take 1 tablet twice daily thanks. Take 2 tablets at noon thanks.",w=>{
   const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.map(a=>a.amounts?.[0]?.quantity.value)).toEqual([1,2]);
   expect(calculateTotalUnits({...opt,dosage:w}).totalUnits).toBe(8);
   for(const a of m)expect(a.syntax?.instructionGraph?.opaqueSpans?.some(x=>x.text.toLowerCase()==="thanks")).toBe(true);
  })
 });
 it.each(["Take 1 tablet twice daily if blorz; Take 4 tablets at noon.","Take 1 tablet twice daily unless blorz. Take 4 tablets at noon.","Take 1 tablet twice daily, Hold if blorz; Take 4 tablets at noon."])("does not close unresolved controlling wording just because a later prescription is recognizable: %s",s=>views(s,w=>{
   expect(nextDueDosesDetailed(w,opt)).toEqual([]);
   expect(()=>calculateTotalUnits({...opt,dosage:w})).toThrow();
 }));
 it.each(["If Zorbix develops. Take 2 tablets at noon.","Take 1 tablet at noon if Zorbix take 3 tablets. Take 2 tablets at 08:00.","If blorz take 2 tablets","Do not (blorz. Take 5 tablets at noon.","Either. Take 2 tablets at noon.","Take 3 tablets. Or blorz."])("does not elevate an interior medication under an unresolved original owner: %s",s=>expect(nextDueDoses(parseSig(s).fhir,opt)).toEqual([]));
});
