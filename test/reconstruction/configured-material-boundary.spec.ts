import { expect,it } from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDoses,toFhirR5Dosages,AdviceArgumentRole as R,type ParseOptions} from "../../src";
const q={orderedAt:"2027-01-01",from:"2027-01-01",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:2};
const material:ParseOptions={instructionConceptMap:{"water and drink":{code:"clinic-mixture",role:R.Material,display:"clinic beverage mixture",i18n:{th:"ส่วนผสมคลินิก"}}}};
function wires(s:string,o:ParseOptions){const p=parseSig(s,o);expect(p.meta.leftoverText,s).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
function cold(s:string,o:ParseOptions){const first=wires(s,o),labels=new Map<string,string>();for(const w of first)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);
 return [...first,...Array.from(labels,([s,locale])=>wires(s,{...o,locale})).flat()];}
const raw="Mix 1 sachet once daily with 30 mL water and drink";
it.each([["",0,undefined,false],[". Take 2 tablets at noon",4,"tab",false],[" then drink at noon",2,"sachet",true]] as const)("preserves the complete registered material and only a separately authored dispensing recipient: %s",(tail,total,unit,drink)=>{
 for(const w of cold(raw+tail,material)){
  const ads=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),frames=ads.flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
  const prep=frames.find(f=>f.predicate.lemma==="mix");expect(prep?.args.find(a=>a.conceptId==="clinic-mixture")).toMatchObject({role:R.Material,quantity:{value:30,unit:"mL"}});
  expect(prep?.args.find(a=>a.role===R.Theme)?.quantity).toMatchObject({value:1,unit:"sachet"});
  expect(frames.filter(f=>f.predicate.lemma==="drink")).toHaveLength(drink?1:0);
  expect(ads.flatMap(a=>(a.amounts??[]).map(d=>d.quantity.unit))).toEqual(unit?[unit]:[]);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);expect(nextDueDoses(w,q).map(d=>d.slice(11,16))).toEqual(unit?["12:00","12:00"]:[]);
 }
});
it("keeps the independent stock or short configured material followed by a genuine patient predicate",()=>{
 for(const o of [{},{instructionConceptMap:{water:{code:"clinic-water",role:R.Substance,display:"water",dietaryMaterial:true,i18n:{th:"น้ำ"}}}}] as ParseOptions[])
  for(const w of cold("Mix 1 sachet with 30 mL water and drink at noon",o)){
   const ads=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),frames=ads.flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
   expect(frames.some(f=>f.predicate.lemma==="drink")).toBe(true);expect(frames.find(f=>f.predicate.lemma==="mix")?.args.some(a=>a.quantity?.value===30&&a.quantity.unit==="mL")).toBe(true);
   expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:2,unit:"sachet"});
  }
});
