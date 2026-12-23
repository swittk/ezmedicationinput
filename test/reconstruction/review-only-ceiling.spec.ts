import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,formatSig,toFhirR5Dosages,calculateTotalUnits,nextDueDoses,FhirPeriodUnit} from "../../src";
const q={orderedAt:"2026-12-01T00:00:00Z",from:"2026-12-01T00:00:00Z",timeZone:"UTC",durationValue:3,durationUnit:FhirPeriodUnit.Day,limit:3};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
function facts(w:ReturnType<typeof wires>[number]){return importCanonicalCourse(w).stages.flatMap(s=>s.administrations);}
it.each([
 ["maximum 3 tablets","quantity","dosage"],["maximum 3 tablets for 2 days","quantity","dosage"],
 ["max 3-5 doses","count","dosage"],["max 3-5 times per week","count","period"],["max 3-5 tablets per day","quantity","period"]
] as const)("retains a review-only bound on the same measured administration without inventing a denominator: %s",(text,kind,scope)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{const a=facts(w).find(r=>r.amounts?.length);
  expect(a?.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});expect(a?.safety?.requiresReview).toBe(true);
  expect(a?.limits).toHaveLength(1);expect(a?.limits?.[0]).toMatchObject({text,valueAsText:kind,scope});
  expect(a?.limits?.[0]?.count).toBeUndefined();expect(a?.limits?.[0]?.amount).toBeUndefined();expect(a?.schedule?.recurrence?.courseLength).toBeUndefined();
  expect(nextDueDoses(w,q).map(t=>new Date(t).getUTCHours())).toEqual([0,6,12]);
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:12,unit:"tab",quantityKind:"maximum"});};
 for(const w of wires("Take 1 tablet every 6 hours, "+text+".")){check(w);
  for(const locale of ["en","th"])for(const c of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(c);}
});
it("a real per-period maximum still applies; a standalone claim cannot become a drug or attach across an authored full stop",()=>{
 for(const w of wires("Take 1 tablet every 6 hours, maximum 3 tablets per day.")){
  const a=facts(w).find(r=>r.amounts?.length);expect(a?.limits?.[0]).toMatchObject({amount:{value:3,unit:"tab"},period:{value:1,unit:"d"}});expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(9);
 }
 for(const text of ["Maximum 3 tablets. Take 2 capsules at noon.","Take 2 capsules at noon. Maximum 3 tablets."]){
  for(const w of wires(text)){const verify=(v:typeof w)=>{const rows=facts(v),real=rows.filter(a=>a.amounts?.length);expect(real.map(a=>a.amounts?.[0].quantity?.value)).toEqual([2]);expect(real[0].limits).toBeUndefined();expect(real[0].schedule?.recurrence?.anchors).toEqual(["NOON"]);expect(nextDueDoses(v,q).map(t=>new Date(t).getUTCHours())).toEqual([12,12,12]);expect(formatSig(v,"long",{locale:"en",realizationMode:"normalized"})).toContain("Maximum 3 tablets");};
   verify(w);for(const locale of ["en","th"])for(const z of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))verify(z);
  }
 }
});
it("retains authored Thai review-only wording alongside a normalized English medication without changing the selected locale",()=>{
 for(const w of wires("กิน 1 เม็ด ทุก 6 ชั่วโมง ไม่เกิน 3-5 ครั้ง ต่อวัน","th")){
  for(const l of ["en","th"])for(const c of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l)){
   const a=facts(c).find(r=>r.amounts?.length);expect(a?.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});
   expect(a?.limits?.[0]).toMatchObject({text:"ไม่เกิน 3-5 ครั้ง ต่อวัน",valueAsText:"count",scope:"period"});
   expect(a?.schedule?.recurrence?.occurrenceCap).toBeUndefined();expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(12);
  }
 }
});
