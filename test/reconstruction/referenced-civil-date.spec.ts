import {expect,it} from "vitest";
import {parseSig,toFhirR5Dosages,importCanonicalCourse,formatSig,nextDueDoses,calculateTotalUnits,registerMedicationLanguagePack} from "../../src";
import {spanish} from "../../examples/language-packs/spanish";
const q={orderedAt:"2027-03-13T21:45:00-05:00",from:"2027-03-13T21:45:00-05:00",timeZone:"America/New_York",limit:3};
function wires(s:string,locale="en"){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
function round(s:string,locale:string,check:(v:any)=>void){for(const w of wires(s,locale)){check(w);for(const loc of ["en","th"])for(const v of wires(formatSig(w,"long",{locale:loc,realizationMode:"normalized"}),loc))check(v);}}
const rows=(w:any)=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations.map(a=>({q:a.amounts?.[0]?.quantity?.value,start:a.phaseStart??s.start,end:a.phaseEnd??s.end,rec:a.schedule?.recurrence})));
it.each([["en","Take 1 tablet every other day at 08:00 starting tomorrow",[14,16,18]],["th","กิน 1 เม็ด เวลา 08:00 ตั้งแต่พรุ่งนี้",[14,15,16]]] as const)("resolves the next local day from the order, not the parser clock or 24h later: %s",(locale,s,days)=>{
 round(s,locale,w=>{expect(rows(w)).toMatchObject([{q:1,start:{anchor:"treatment-day-start",displacement:{value:1,unit:"d"}}}]);
  expect(nextDueDoses(w,q)).toEqual(days.map(d=>"2027-03-"+d+"T08:00:00-04:00"));});
});
it("keeps an inclusive last civil day without inventing an opening",()=>{
 round("Take 1 tablet daily at 08:00 until tomorrow","en",w=>{
  const [r]=rows(w);expect(r.start).toBeUndefined();expect(r.end).toMatchObject({anchor:"treatment-day-start",displacement:{value:2,unit:"d"}});
  expect(nextDueDoses(w,q)).toEqual(["2027-03-14T08:00:00-04:00"]);
 });
});
it.each(["Take 2 tablets at noon. Take 1 tablet daily beginning on the date of discharge.","Take 1 tablet daily beginning on the date of discharge. Take 2 tablets at noon."])("retains an actual unknown event, independently known dose, and no invented visit or total: %s",s=>{
 round(s,"en",w=>{const r=rows(w);expect(r).toHaveLength(2);const a=r.find(x=>x.q===1)!,b=r.find(x=>x.q===2)!;
  expect(a.start).toMatchObject({anchor:"unresolved",description:"beginning on the date of discharge"});expect(a.start?.contextCode).toBeUndefined();expect(a.rec?.period).toBe(1);
  expect(b.start).toBeUndefined();expect(b.rec?.anchors).toEqual(["NOON"]);
  expect(()=>nextDueDoses(w,q)).toThrow(/requires a treatment-start offset/);
  expect(()=>calculateTotalUnits({...q,dosage:w,durationValue:3,durationUnit:"d"})).toThrow(/requires a treatment-start offset/);
 });
});
it("does not turn an Activity into a civil boundary or discard an actual calendar date",()=>{
 for(const w of wires("Take 1 tablet at 08:00 before surgery"))expect(rows(w)[0].start).toBeUndefined();
 for(const w of wires("Take 1 tablet daily at 08:00 beginning on 2027-03-15"))expect(nextDueDoses(w,q)[0]).toBe("2027-03-15T08:00:00-04:00");
});
it("installs and replaces original day meanings without changing the clinical calendar relation",()=>{
 const locale="qct",s="Tome un comprimido por vía oral a las ocho desde futurdia";
 const base={...spanish.lexicon,dateGovernors:[...spanish.lexicon.dateGovernors??[],{relation:"start-inclusive" as const,surface:"desde"}]};
 for(const n of [3,2]){registerMedicationLanguagePack({...spanish,locale,lexicon:{...base,relativeCivilDates:{deicticDays:[{surface:"futurdia",daysAfterOrder:n}]}}});
 for(const w of wires(s,locale))expect(rows(w)[0].start).toMatchObject({anchor:"treatment-day-start",displacement:{value:n,unit:"d"}});}
 registerMedicationLanguagePack({...spanish,locale,lexicon:base});
 for(const w of wires(s,locale))expect(rows(w)[0]?.start?.anchor).not.toBe("treatment-day-start");
});

it("uses an edited ending rather than replaying old boundary wording",()=>{
 for(const original of wires("Take 1 tablet daily at 08:00 until tomorrow").slice(1,3)){
  const wire=JSON.parse(JSON.stringify(original,(k,v)=>k==="valueQuantity"||k==="valueDuration"||k==="offsetDuration"?{...v,...(v?.value===2&&v?.unit==="d"?{value:3}:{})}:v));
  // Inspect the selected clinical boundary, not text or a new start.
  expect(rows(wire)[0].end?.displacement?.value).toBe(3);
  const due=["2027-03-14T08:00:00-04:00","2027-03-15T08:00:00-04:00"];
  expect(nextDueDoses(wire,q)).toEqual(due);
  for(const loc of ["en","th"])for(const w of wires(formatSig(wire,"long",{locale:loc,realizationMode:"normalized"}),loc))expect(nextDueDoses(w,q)).toEqual(due);
 }
});
