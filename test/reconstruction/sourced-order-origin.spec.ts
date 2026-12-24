import {it,expect} from "vitest";
import {parseSig,formatSig,nextDueDoses,nextDueDosesDetailed,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const q={from:"2027-01-04T04:20:00Z",orderedAt:"2027-01-04T04:20:00Z",limit:3,timeZone:"UTC"};
const once=["2027-01-04T10:20:00+00:00"],again=[...once,"2027-01-04T18:20:00+00:00","2027-01-05T02:20:00+00:00"];
function views(text:string,locale:"en"|"th"="en"){const p=parseSig(text,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function across(text:string,check:(wire:any)=>void,loc:"en"|"th"="en"){
 for(const w of views(text,loc)){check(w);for(const locale of ["en","th"] as const)for(const v of views(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))check(v);}
}
it.each([["Take 1 tablet in 6 hours from now",once],["Take 1 tablet in 6 hours from now every 8 hours",again],
 ["Take 1 tablet every 8 hours starting after 6 hours",again],["Take 1 tablet every 8 hours starting in 6 hours",again]] as const)("keeps actual order origin and a separate cadence: %s",(text,times)=>across(text,w=>{
 expect(nextDueDoses(w,q)).toEqual(times);const s=importCanonicalCourse(w).stages[0],a=s.administrations[0];expect((a.phaseStart??s.start)?.displacement?.value).toBe(6);expect(a.amounts?.[0]?.quantity?.value).toBe(1);expect(a.schedule?.recurrence?.period).toBe(times===once?undefined:8);
}));
it.each([true,false])("keeps a separate 07:00 dose independent of the displayed elapsed heading: %s",first=>{
 const t=["Take 1 tablet in 6 hours from now","Take 3 tablets at 07:00"];across((first?t:t.reverse()).join(". "),w=>
  expect(nextDueDosesDetailed(w,q).map(x=>[x.time,x.administration.amounts?.[0]?.quantity?.value])).toEqual([
  ["2027-01-04T07:00:00+00:00",3],[once[0],1],["2027-01-05T07:00:00+00:00",3]]));
});
it("uses the edited FHIR displacement, not the earlier source words",()=>{
 const p=parseSig("Take 1 tablet every 8 hours starting in 6 hours"),r5:any=JSON.parse(JSON.stringify(p.fhir)),r6:any=JSON.parse(JSON.stringify(p.fhirNext));
 const step=r5[0].modifierExtension[0].extension.find((x:any)=>x.url==="step");
 step.extension.find((x:any)=>x.url==="start").extension.find((x:any)=>x.url==="offsetDuration").valueQuantity.value=9;
 r6.step[0].start.offsetDuration.value=9;
 for(const w of [r5,r6])for(const locale of ["en","th"] as const)for(const c of views(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))
  expect(nextDueDoses(c,{...q,limit:1})).toEqual(["2027-01-04T13:20:00+00:00"]);
});
it.each(["in 6–8 hours from now","after 6 hours","in 6 hours from noon","after dialysis","in six Zorbix from now"])("does not manufacture a known order displacement from %s",phrase=>{
 for(const w of views("Take 1 tablet "+phrase))expect(nextDueDoses(w,q)).toEqual([]);
});
it("keeps prohibited delayed quantities out of the positive schedule",()=>across("Do not take 2 tablets in 6 hours from now. Take 1 tablet at noon.",w=>{
 expect(nextDueDosesDetailed(w,q).map(x=>x.administration.amounts?.[0]?.quantity?.value)).toEqual([1,1,1]);
}));
