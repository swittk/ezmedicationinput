import {it,expect} from "vitest";
import {formatSig,importCanonicalCourse,parseSig,nextDueDosesDetailed,calculateTotalUnits,toFhirR5Dosages} from "../../src";
const week={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:12,durationValue:7,durationUnit:"d" as const};
function wires(s:string,locale:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>JSON.parse(JSON.stringify(v)) as typeof v);}
type Wire=ReturnType<typeof wires>[number];
function cold(source:string,locale:string,check:(w:Wire)=>void){for(const w of wires(source,locale)){check(w);for(const l of ["en","th"])for(const d of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(d);}}

it.each([
 ["Take 1 tablet at 08:00 on Monday or at 09:00 on Tuesday and take 2 tablets at 18:30 on Thursday except Sunday.","en","18:30",true],
 ["Take 1 tablet at 08:00 on Monday or at 09:00 on Tuesday and take 2 tablets on Thursday for 2 weeks.","en","00:00",false],
 ["กิน 1 เม็ด เวลา 08:00 วันจันทร์ หรือ เวลา 09:00 วันอังคาร และกิน 2 เม็ด วันพฤหัสบดี เป็นเวลา 2 สัปดาห์","th","00:00",false]
] as const)("a distributed measured choice composes with an independently authored prescription: %s",(source,locale,clock,exclude)=>{
 cold(source,locale,w=>{const r=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(r.map(x=>x.amounts?.[0]?.quantity?.value)).toEqual([1,1,2]);expect(r.map(x=>x.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"],["tue"],["thu"]]);
  expect(r[0].choice!.groupId).toBe(r[1].choice!.groupId);expect(r[0].choice!.branchId).not.toBe(r[1].choice!.branchId);expect(r[2].choice).toBeUndefined();
  if(exclude)expect(r.map(m=>m.excludedWeekdays??[])).toEqual([[],[],["sun"]]);else expect(r.map(m=>m.schedule?.recurrence?.courseLength?.value)).toEqual([undefined,undefined,2]);
  for(const [i,stamp] of ["04T08:00","05T09:00"].entries()){const c=r[i].choice!,q={...week,alternativeChoices:{[c.groupId]:c.branchId}};
   expect(nextDueDosesDetailed(w,q).filter(d=>d.time<"2027-01-11").map(d=>[d.time.slice(8,16),d.administration.amounts?.[0]?.quantity?.value])).toEqual([[stamp,1],["07T"+clock,2]]);
   expect(calculateTotalUnits({dosage:w,...q}).totalUnits).toBe(3);}
 });
});
it("an outer alternative is not an independently compulsory prescription, including after nested EN and TH labels",()=>{
 cold("Take 1 tablet on Monday or Wednesday or take 2 tablets Friday.","en",w=>{
  const r=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  expect(r.map(m=>m.amounts?.[0]?.quantity?.value)).toEqual([1,1,2]);const [a,b,f]=r.map(x=>x.choice!);
  expect(a.groupId).toBe(f.groupId);expect(b.branchId).toBe(a.branchId);expect(f.branchId).not.toBe(a.branchId);
  expect(a.nested!.groupId).toBe(b.nested!.groupId);expect(a.nested!.branchId).not.toBe(b.nested!.branchId);
  for(const [arm,day] of [[a,"04"],[b,"06"],[f,"08"]] as const){const picked:{[k:string]:string}={[arm.groupId]:arm.branchId};if(arm.nested)picked[arm.nested.groupId]=arm.nested.branchId;
   const q={...week,alternativeChoices:picked};
   expect(nextDueDosesDetailed(w,q).filter(d=>d.time<"2027-01-11").map(d=>[d.time.slice(8,10),d.administration.amounts?.[0]?.quantity?.value])).toEqual([[day,day==="08"?2:1]]);
  }
 });
});
