import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,calculateTotalUnits} from "../../src";
function read(raw:string){return parseSig(raw).meta.canonical.course!.stages[0].administrations;}
it("reads serial list commas in the scope of the original following OR and never changes an overt AND",()=>{
 const p=parseSig("Take 1 tablet once weekly on Monday, Tuesday or Wednesday.");
 function check(q:typeof p){const m=q.meta.canonical.course!.stages[0].administrations;
  expect(m.map(x=>x.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"],["tue"],["wed"]]);
  expect(new Set(m.map(x=>x.choice?.groupId)).size).toBe(1);expect(new Set(m.map(x=>x.choice?.branchId)).size).toBe(3);
  for(const a of m){const c=a.choice!,choice={[c.groupId]:c.branchId};for(const dosage of [q.meta.canonical.course!,q.fhir,q.fhirNext,toFhirR5Dosages(q.fhirNext)])
   expect(calculateTotalUnits({dosage,alternativeChoices:choice,durationValue:7,durationUnit:"d",timeZone:"UTC",orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z"}).totalUnits).toBe(1);}
 }check(p);for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])for(const locale of ["en","th"] as const)
  check(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale}));
 expect(read("Take 1 tablet on Monday and Tuesday or Wednesday.").map(x=>x.schedule?.recurrence?.dayOfWeek)).toEqual([["mon","tue"],["wed"]]);
});
it("uses the same original series delimiter for medication operands; explicit conjunction and sealed order remain independent",()=>{
 const m=read("Take 1 tablet at noon, take 2 tablets at noon or take 3 tablets at noon.");expect(m.map(a=>a.amounts?.[0]?.quantity?.value)).toEqual([1,2,3]);
 expect(new Set(m.map(x=>x.choice?.groupId)).size).toBe(1);expect(new Set(m.map(x=>x.choice?.branchId)).size).toBe(3);
 const a=read("Take 1 tablet at noon and take 2 tablets at noon or take 3 tablets at noon.");expect(a[0].choice).toEqual(a[1].choice);expect(a[0].choice).not.toEqual(a[2].choice);
});