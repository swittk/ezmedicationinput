import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,formatSig,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:1,durationUnit:"d" as const,limit:4};
const wires=(s:string,locale?:string)=>{const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);};
it.each([
 ["5 tablets/day","amount",4],["3 doses/day","count",6],["3-5 doses/day","uncertain-count",8],["3-5 tablets/day","uncertain-quantity",8],
 ["3 tablets/week","amount",2],["3 doses/8hours","count",8]
] as const)("a compact quotient carries its original numerator domain and denominator into one upper-bound relation: %s",(upper,kind,total)=>{
 const source="Take 2 tablets every 6 hours, max "+upper+".";
 function check(w:ReturnType<typeof wires>[number]){
  const xs=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),a=xs.find(x=>x.amounts?.length)!;
  expect(a?.amounts?.[0].quantity).toMatchObject({value:2,unit:"tab"});
  if(kind==="amount"){expect(a.limits?.[0].scope).toBe("period");expect(a.limits?.[0].amount?.unit).toBe("tab");expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();}
  else if(kind==="count")expect(a.schedule?.recurrence?.occurrenceCap).toMatchObject({max:3,period:upper.includes("8hours")?8:1,periodUnit:upper.includes("8hours")?"h":"d"});
  else{expect(a.safety?.requiresReview).toBe(true);expect(a.limits?.[0]).toMatchObject({scope:"period",valueAsText:kind==="uncertain-count"?"count":"quantity",text:"max "+upper});
    expect(a.limits?.[0].amount).toBeUndefined();expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();}
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:total,unit:"tab"});
  const today=nextDueDoses(w,q).filter(t=>t.startsWith("2027-01-04"));expect(today).toHaveLength(total/2);
 }
 for(const w of wires(source)){check(w);for(const l of ["en","th"])for(const z of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(z);}
});
it("keeps patient mass inside the selected limit and never bills a standalone ceiling",()=>{
 for(const text of ["Take 1 mg/kg every 6 hours, maximum 2 mg/kg/day.","Take 1 mg/kg every 6 hours, maximum 2 mg/kg per day."]){
  const check=(w:ReturnType<typeof wires>[number])=>{const a=importCanonicalCourse(w).stages[0].administrations[0];
   expect(a.limits?.[0]).toMatchObject({scope:"period",period:{value:1,unit:"d"},amount:{value:2,unit:"mg/kg"}});
   expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:2,unit:"mg/kg"});
   expect(calculateTotalUnits({...q,dosage:w,patientWeightKg:20})).toMatchObject({totalUnits:40,unit:"mg"});};
  for(const w of wires(text)){check(w);for(const l of ["en","th"])for(const z of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(z);}
 }
 for(const w of wires("Maximum 3 doses/day.")){expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length)).toEqual([]);expect(nextDueDoses(w,q)).toEqual([]);}
});
it.each(["max 3 to 5 doses in 24 hours","max 3-5 times in 24 hours","max 3 to 5 times a day","max 0-3 doses per day","max daily 3-5 tablets"])("one original numerator and denominator can select a true period without charging either endpoint: %s",max=>{
 for(const w of wires("1 tab q6h "+max)){const verify=(z:typeof w)=>{const a=importCanonicalCourse(z).stages[0].administrations[0];
  expect(a.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});expect(a.limits?.[0]).toMatchObject({scope:"period",valueAsText:max.includes("tablets")?"quantity":"count",text:max});
  expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();expect(calculateTotalUnits({...q,dosage:z}).totalUnits).toBe(4);};
  verify(w);for(const loc of ["en","th"])for(const z of wires(formatSig(w,"long",{locale:loc,realizationMode:"normalized"}),loc))verify(z);}
});
it("a real counted 24-hour window can bind in either position; an unlicensed pair of denominators cannot silently override",()=>{
 for(const max of ["maximum 3 doses in 24 hours","maximum per 24 hours 3 doses"]){for(const w of wires("Take 2 tablets every 6 hours, "+max)){
  const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.schedule?.recurrence?.occurrenceCap).toEqual({max:3,period:24,periodUnit:"h"});
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(6);}}
 for(const max of ["maximum per day 3 doses per week","maximum 3 doses in day"]){for(const w of wires("Take 2 tablets every 6 hours, "+max)){
  expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(a=>a.schedule?.recurrence?.occurrenceCap)).toBe(false);}}
});

it("retains an unregistered upper unit as text without assigning the noun a drug, unit, or administration",()=>{
 for(const max of ["max 3-5 zorbix","maximum 3 zorbix nodules"]){for(const w of wires("1 tab q6h "+max)){
  const verify=(z:typeof w)=>{const a=importCanonicalCourse(z).stages.flatMap(s=>s.administrations).find(a=>a.amounts?.length)!;
   expect(a.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});expect(a.limits?.[0]).toMatchObject({text:max,scope:"dosage",valueAsText:"quantity"});
   expect(a.limits?.[0].amount).toBeUndefined();expect(a.schedule?.recurrence?.occurrenceCap).toBeUndefined();expect(calculateTotalUnits({...q,dosage:z}).totalUnits).toBe(4);};
  verify(w);for(const loc of ["en","th"])for(const z of wires(formatSig(w,"long",{locale:loc,realizationMode:"normalized"}),loc))verify(z);}}
 for(const w of wires("Maximum 3 zorbix.")){expect(nextDueDoses(w,q)).toEqual([]);}
});
