import {expect,it} from "vitest";
import {RouteCode,parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,nextDueDoses} from "../../src";
const context={from:"2027-01-04",orderedAt:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:12};
const wires=(text:string,locale="en")=>{const p=parseSig(text,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));};
it.each(["1 drop OD QID OD","Instill 1 drop OD QID OD","1 drop in the right eye QID OD"])("corroborates the existing real right eye without creating another recipient: %s",s=>{
 expect(parseSig(s).meta.segments?.map(x=>x.text).join(" ")).toBe(s);
 const check=(w:any)=>{const aa=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);expect(aa).toHaveLength(1);
  expect(aa[0].target?.coding?.[0]).toMatchObject({system:"http://snomed.info/sct",code:"1290032005"});expect(aa[0].amounts![0].quantity).toMatchObject({value:1,unit:"drop"});
  expect(aa[0].schedule?.recurrence?.frequency).toBe(4);expect(calculateTotalUnits({...context,dosage:w}).totalUnits).toBe(8);};
 for(const a of wires(s)){check(a);for(const locale of ["en","th"])for(const b of wires(formatSig(a,"long",{locale,realizationMode:"normalized"}),locale))check(b);}
});
it.each(["1 drop OD QID OS","1 tab OD BID","Instill 1 drop OD BID QID"])("cannot erase a conflict with an unrelated or ineligible site: %s",s=>{
 const check=(w:any)=>{expect(()=>nextDueDoses(w,context)).toThrowError(expect.objectContaining({code:"timing-code-repeat-conflict"}));};
 for(const w of wires(s)){check(w);for(const l of ["en","th"])for(const v of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(v);}
});
it("confirms the physical place, not an additional per-target allocation; an independent dose still owns its own site",()=>{
 for(const s of ["2 drops in each eye BID OU","Instill 2 drops in each eye BID OU"]){
  for(const w of wires(s)){expect(calculateTotalUnits({...context,dosage:w}).totalUnits).toBe(16);}
 }
 for(const w of wires("Instill 1 drop OD QID OD. Instill 2 drops OS BID.")){
  const meds=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(meds.map(m=>[m.target?.coding?.[0].code,m.amounts![0].quantity?.value,m.schedule?.recurrence?.frequency])).toEqual([["1290032005",1,4],["1290031003",2,2]]);
  expect(calculateTotalUnits({...context,dosage:w}).totalUnits).toBe(16);
 }
});

it("requires the original coding system as well as its code, including for a configured locative",()=>{
 for(const system of ["http://snomed.info/sct","urn:clinic"]){
  const opts={siteCodeMap:{"clinic Zor":{coding:{system,code:"1290032005"},text:"clinic Zor",routeHint:RouteCode["Ophthalmic route"]}}};
  for(const s of ["1 drop in clinic Zor QID OD","Instill 1 drop in clinic Zor QID OD"]){
   const w=parseSig(s,opts).fhirNext,a=importCanonicalCourse(w).stages[0].administrations[0];
   expect(a.target?.coding?.[0]).toMatchObject({system,code:"1290032005"});
   if(system==="urn:clinic")expect(()=>nextDueDoses(w,context)).toThrowError(expect.objectContaining({code:"timing-code-repeat-conflict"}));
   else expect(calculateTotalUnits({...context,dosage:w}).totalUnits).toBe(8);
  }
 }
});
