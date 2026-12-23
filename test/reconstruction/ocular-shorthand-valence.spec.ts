import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
import type {ParseOptions} from "../../src/types";
const q={from:"2027-01-04",orderedAt:"2027-01-04",timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
function views(text:string,o?:ParseOptions){const p=parseSig(text,o);
 return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
const rows=(w:Parameters<typeof importCanonicalCourse>[0])=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
it.each([
 ["Instill 1 drop OD BID","1290032005","54485002","drop",4],["Instill OU 1 drop twice daily","40638003","54485002","drop",8],
 ["Use 1 drop IVTOS at noon","1290031003","418401004","drop",2],["Instill 1 drop AU at noon","34338003","10547007","drop",4],
 ["Use 1 mg OS ophthalmic at noon","1290031003","54485002","mg",2],["Use OS 1 mg ophthalmic at noon","1290031003","54485002","mg",2]
] as const)("keeps the original target and specific route in actual original and detached generated directions: %s",(s,site,route,unit,total)=>{
 const raw=views(s),labels=new Map<string,string>();for(const w of raw)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);
 for(const w of [...raw,...[...labels.entries()].flatMap(([t,locale])=>views(t,{locale}))]){
  const a=rows(w).find(a=>a.amounts?.length);expect(a?.target?.coding?.[0].code).toBe(site);expect(a?.route?.coding?.[0]?.code).toBe(route);
  expect(a?.amounts?.[0].quantity).toMatchObject({value:1,unit});expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
 }
});
it("keeps systemic OD on the originating medication and cannot corroborate a local eye with an unrelated source",()=>{
 for(const w of views("Use 1 tablet OD")){const a=rows(w).find(a=>a.amounts?.length);expect(a?.target).toBeUndefined();expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2);}
 for(const s of ["Use 1 tablet OU","Use OU 1 tablet","Use 1 mg OS orally","Use 1 tablet OS. Instill 1 drop ophthalmic at noon"])
  for(const w of views(s))for(const a of rows(w))if(a.amounts?.[0].quantity?.unit!=="drop")expect(a.target?.coding?.[0].code).toBeUndefined();
 for(const w of views("Use OU daily",{context:{dosageForm:"tablet"}}))expect(rows(w).some(a=>a.target?.coding?.length)).toBe(false);
});

it("distinguishes selected Site focus from an Only-if guard, including the provider's opposite nominal word order",()=>{
 for(const [text,target,total] of [["Instill 1 drop OS only BID","left eye only",4],["Instill 1 drop OU only BID","both eyes only",8],["Instill only the left eye 1 drop twice daily","left eye only",4]] as const){
  const raw=views(text),labels=new Map<string,string>();for(const w of raw)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);
  for(const w of [...raw,...[...labels].flatMap(([s,locale])=>views(s,{locale}))]){expect(rows(w).find(a=>a.amounts?.length)?.target?.text).toBe(target);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);}
 }
 for(const w of views("Instill 1 drop OS only if pain"))expect(rows(w).find(a=>a.amounts?.length)?.target?.text).toBe("left eye");
});

it("a headless prescription owns only its original anatomical target",()=>{
 const s="Instill 1 drop OS only BID. 2 drops OD at 20:00",raw=views(s);
 for(const w of raw)expect(rows(w).find(a=>a.amounts?.[0]?.quantity?.value===2)?.method).toBeUndefined();
 const labels=new Map<string,string>();for(const w of raw)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);
 for(const w of [...raw,...[...labels].flatMap(([s,locale])=>views(s,{locale}))]){
  const med=rows(w).filter(a=>a.amounts?.length);
  expect(med.find(a=>a.amounts![0].quantity?.value===2)?.target?.coding?.[0]?.code).toBe("1290032005");
  expect(med.find(a=>a.amounts![0].quantity?.value===1)?.target?.coding?.[0]?.code).toBe("1290031003");
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(8);
 }
 for(const [text,expected] of [["1 g to each eye at noon",4],["1 g in both eyes at noon",2]] as const)
  for(const w of views(text))expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(expected);
 for(const text of ["2 mg OU at noon","2 drops near the left elbow at noon","2 mL water","2 drops before surgery"])
  for(const w of views(text))expect(rows(w).filter(a=>a.amounts?.length),text).toHaveLength(0);
});
