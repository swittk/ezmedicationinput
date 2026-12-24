import {expect,it} from "vitest";
import {AdviceArgumentRole as R,calculateTotalUnits,EventTiming as E,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages,type ParseOptions} from "../../src";
const concept=(code:string,eventTiming:E,display:string,i18n?:Record<string,string>)=>({
  role:R.Time,code,eventTiming,display,i18n,coding:{code,system:"urn:example:clinic-clock"}});
const first=concept("bell-one",E.Breakfast,"first bell",{th:"ระฆังเช้า"});
const second=concept("bell-two",E.Dinner,"last bell",{th:"ระฆังเย็น"});
const options:ParseOptions={instructionConceptMap:{wardbell:first,restbell:second,
  dinner:concept("new-dinner",E.Breakfast,"new dinner"),noon:{role:R.Object,code:"menu",display:"menu"},
  "check-in bell":concept("check-in",E.Lunch,"check-in bell")}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
type Wire=ReturnType<typeof wires>[number];
const query={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",durationValue:7,durationUnit:"d" as const,limit:20,timeZone:"UTC",
 eventClock:{CM:"08:12",CV:"18:43",NOON:"12:07"}};
function paths(s:string,check:(w:Wire)=>void){
 const p=parseSig(s,options);expect(p.meta.leftoverText,s).toBeFalsy();
 for(const w of wires(p)){
   check(w);
   for(const locale of ["en","th"] as const){
     const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),fresh=parseSig(label,{...options,locale});
     expect(fresh.meta.leftoverText,label).toBeFalsy();for(const copy of wires(fresh))check(copy);
   }
 }
}
it("each selected relation sees the original pair of caller-named events in both languages and all carriers",()=>paths(
 "Take 1 tablet 30 minutes before or 1 hour after wardbell and restbell",w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(a.map(r=>r.schedule?.recurrence?.anchors)).toEqual([["ACM","ACV"],["PCM","PCV"]]);
 expect(a.map(r=>r.schedule?.recurrence?.offset)).toEqual([30,60]);
 for(const [i,r] of a.entries()){
  expect(r.schedule?.recurrence?.eventNouns?.map(n=>n.noun.coding?.[0].code)).toEqual(["bell-one","bell-two"]);
  const c=r.choice!,q={...query,alternativeChoices:{[c.groupId]:c.branchId}};
  expect(nextDueDosesDetailed(w,q).filter(x=>x.time.startsWith("2027-01-04")).map(x=>x.time.slice(11,16))).toEqual(i?["09:12","19:43"]:["07:42","18:13"]);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(14);
 }
}));
it.each([
 ["Take 1 tablet after supper",E["After Dinner"]],["กิน 1 เม็ด หลังอาหารเย็น",E["After Dinner"]],
 ["กิน 1 เม็ด ตอนเที่ยง",E.Noon],["Take 1 tablet before dinner",E["Before Breakfast"]],
 ["Take 1 tablet before check-in bell",E["Before Lunch"]]
] as const)("the exact authentic noun and polarity survive shadowed canonical-equivalent words: %s",(s,when)=>paths(s,w=>{
 const a=importCanonicalCourse(w).stages[0].administrations[0];
 expect(a.schedule?.recurrence?.anchors).toEqual([when]);expect(a.amounts?.[0]?.quantity?.value).toBe(1);
}));
it.each(["Take 1 tablet at noon","Take 1 tablet before check in bell"])("does not substitute a shadowed stock noun or ignore physical punctuation: %s",s=>{
 const p=parseSig(s,options);expect(p.meta.canonical.course?.stages.flatMap(x=>x.administrations).some(a=>a.schedule?.recurrence?.anchors?.length)).toBe(false);
});
it("an externally edited event retires the old noun; edited displacement still applies to the original event",()=>{
 const p=parseSig("Take 2 tablets 30 minutes before restbell",options);
 for(const w of [structuredClone(p.fhir),structuredClone(toFhirR5Dosages(p.fhirNext))]){
  const r=w[0].timing!.repeat!;expect(r._when?.[0]?.extension).toBeTruthy();
  r._when![0]!.extension!.push({url:"urn:example:unrelated",valueString:"keep"});
  const original=structuredClone(w);r.when![0]=E["Before Breakfast"];
  const a=importCanonicalCourse(w).stages[0].administrations[0];
  expect(a.schedule?.recurrence?.eventNouns).toBeUndefined();
  for(const locale of ["en","th"] as const){
   const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),fresh=parseSig(label,{...options,locale});
   expect(fresh.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual([E["Before Breakfast"]]);
  }
  original[0].timing!.repeat!.offset=55;
  const a2=importCanonicalCourse(original).stages[0].administrations[0];
  expect(a2.schedule?.recurrence?.eventNouns?.[0].noun.coding?.[0].code).toBe("bell-two");
  expect(a2.schedule?.recurrence?.offset).toBe(55);expect(formatSig(original,"long",{locale:"en",realizationMode:"normalized"})).toContain("55 minutes before");
 }
});
it("reads an edited R6 anchor, without treating its old primitive annotation as a second source of timing",()=>{
 const p=parseSig("Take 2 tablets 30 minutes before restbell",options),r6=structuredClone(p.fhirNext);
 const r=r6.step![0].component![0].timing!.repeat!;
 r.when![0]=E["Before Breakfast"];r.offset=40;
 r._when![0]!.extension!.push({url:"urn:example:unrelated",valueString:"preserved"});
 const migrated=toFhirR5Dosages(r6);
 expect(migrated[0].timing?.repeat?._when?.[0]?.extension?.some(e=>e.url==="urn:example:unrelated")).toBe(true);
 for(const w of [r6,migrated]){
  const row=importCanonicalCourse(w).stages[0].administrations[0],rec=row.schedule?.recurrence;
  expect(rec?.anchors).toEqual([E["Before Breakfast"]]);expect(rec?.offset).toBe(40);expect(rec?.eventNouns).toBeUndefined();
  expect(nextDueDosesDetailed(w,query)[0].time.slice(11,16)).toBe("07:32");
 }
});
