import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
const days={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
function cold(s:string){const raw=wires(s),labels=new Map<string,string>();for(const w of raw)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);return [...raw,...Array.from(labels,([t,l])=>wires(t,l)).flat()];}
it.each([["1 drop OD to left eye","1290031003","54485002",1],["1 drop daily to left eye","1290031003","54485002",1],
 ["1 drop OD to skin","181469002",undefined,1],["1 drop to skin once daily","181469002",undefined,1],
 ["1 drop od to hair","386045008",undefined,1],["1 drop OD BID","1290032005","54485002",2]] as const)
 ("keeps the nominal amount, original target, and actual frequency of %s",(text,site,route,freq)=>{
  for(const w of cold(text)){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);expect(a).toHaveLength(1);
   expect(a[0].amounts?.[0].quantity).toMatchObject({value:1,unit:"drop"});expect(a[0].route?.coding?.[0]?.code).toBe(route);
   expect(a[0].target?.coding?.[0]?.code).toBe(site);expect(a[0].schedule?.recurrence?.frequency).toBe(freq);expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(2*freq);}
 });
it.each(["1 bottle once daily to hair","2 visits at noon to left eye","1 drop to skin","1 drop for 2 days to skin","maximum 1 drop to skin once daily"])("doesn't use a weak Site or nondose to create an administration: %s",text=>{
 for(const w of wires(text))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(r=>r.amounts?.length)).toBe(false);
});
