import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,formatSig,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:1,durationUnit:"d" as const,limit:4};
const clone=<T,>(x:T):T=>JSON.parse(JSON.stringify(x));
const wires=(s:string,locale?:string)=>{const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(clone);};
it.each([
 ["max 3 doses in any day", "civil-count"], ["max 3 doses within 2 days","civil-count"], ["max 3 doses over 1 month","civil-count"],
 ["max 3-5 doses within 2 weeks","civil-range"],["max 3 tablets over 1 day","civil-amount"],
 ["max 3 doses in any 24 hours","elapsed-count"],["max 3 tablets over 24 hours","elapsed-amount"]
])("selects genuinely rolling elapsed time but never equates rolling civil units to elapsed hours: %s",(max,kind)=>{
 const check=(w:ReturnType<typeof wires>[number])=>{
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(a=>a.amounts?.length)!;
  expect(a.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});
  if(kind==="elapsed-count")expect(a.schedule?.recurrence?.occurrenceCap).toEqual({max:3,period:24,periodUnit:"h"});
  else if(kind==="elapsed-amount")expect(a.limits).toContainEqual(expect.objectContaining({amount:expect.objectContaining({value:3,unit:"tab"}),period:expect.objectContaining({value:24,unit:"h"})}));
  else{expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();const l=a.limits?.[0];expect(l).toMatchObject({scope:"period",text:max});
   if(kind==="civil-count")expect(l?.count).toBe(3);else expect(l?.valueAsText).toBe(kind==="civil-range"?"count":"quantity");
   expect(l?.amount).toBeUndefined();expect(l?.period).toBeUndefined();}
  const n=kind.startsWith("elapsed")?3:4;expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(n);
  expect(nextDueDoses(w,q).filter(t=>t.startsWith("2027-01-04"))).toHaveLength(n);};
 for(const w of wires("Take 1 tablet every 6 hours, "+max+".")){check(w);
  for(const loc of ["en","th"])for(const z of wires(formatSig(w,"long",{locale:loc,realizationMode:"normalized"}),loc))check(z);}
});
it("does not reuse the original count label after a detached editor changes the count, note or scope",()=>{
 const text="max 3 doses in any day",p=parseSig("Take 1 tablet every 6 hours, "+text+".");
 for(const kind of ["count","text","scope"] as const){
  const r6=clone(p.fhirNext),lim=r6.step![0].component![0].safety!.doseLimit![0];
  const r5=clone(p.fhir);
  const find=(v:any):any=>{if(v?.url==="doseLimit")return v; if(v&&typeof v==="object")for(const x of Object.values(v)){const f=find(x);if(f)return f;}};
  const ext=find(r5).extension;
  if(kind==="count"){lim.valueInteger=5;ext.find((x:any)=>x.url==="valueInteger").valueInteger=5;}
  if(kind==="text"){lim.text="Call the clinic.";ext.find((x:any)=>x.url==="text").valueString=lim.text;}
  if(kind==="scope"){lim.scope="administration";ext.find((x:any)=>x.url==="scope").valueCode=lim.scope;}
  for(const v of [r5,r6]){const w=formatSig(v,"long",{locale:"en",realizationMode:"normalized"}),n=kind==="count"?5:3;
   expect(w).toContain(String(n)+" administrations");if(kind==="text")expect(w).toContain("Call the clinic.");
   expect(importCanonicalCourse(v).stages[0].administrations[0].limits?.[0].authoredCountWording).toBeUndefined();}
 }
});
