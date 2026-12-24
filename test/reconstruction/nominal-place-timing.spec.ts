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
it.each(["1 g clean skin","1 bottle clean skin BID","1 g skin for 2 days","1 bottle once daily to hair","2 visits at noon to left eye","1 drop to skin","1 drop for 2 days to skin","maximum 1 drop to skin once daily"])("doesn't use a weak Site or nondose to create an administration: %s",text=>{
 for(const w of wires(text))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(r=>r.amounts?.length)).toBe(false);
});

it("keeps a local indication, displaced maximum, and cadence on the original measured noun without inventing a drug Action",()=>{
 const q="1 tab PO q6h PRN pain, maximum 0.5 tab/day";
 for(const w of wires(q)){
  const x=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
  expect(x?.syntax?.instructionGraph?.actions?.length??0).toBe(0);
  for(const s of [w,...(["en","th"] as const).flatMap(l=>wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))]){
    const c=importCanonicalCourse(s),r=c.stages.flatMap(t=>t.administrations).find(y=>y.amounts?.length)!;
    expect(r?.amounts?.[0]?.quantity.value).toBe(1);expect(r.asNeeded).toBe(true);
    expect(r.syntax?.prn?.reason?.coding?.code).toBe("22253000");
    expect(r.schedule?.recurrence).toMatchObject({period:6,periodUnit:"h"});
    expect(r.limits).toContainEqual(expect.objectContaining({scope:"period",amount:expect.objectContaining({value:0.5,unit:"tab"}),period:expect.objectContaining({value:1,unit:"d"})}));
    expect(calculateTotalUnits({...days,dosage:s}).explanation).toMatch(/retained but could not be applied/i);
    // Public model and both cold parses must not normalize the impossible
    // 0.5/day ceiling into a higher daily allowance.
    expect(formatSig(c,"long",{locale:"en",realizationMode:"normalized"})).toMatch(/0\.5/);
  }
 }
 for(const text of ["1 tablet by mouth PRN pain every 6 hours","PRN pain 1 tablet by mouth every 6 hours","1 tablet every 6 hours PRN pain"]){
  for(const w of cold(text)){
   const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
   expect(a.asNeeded).toBe(true);expect(a.schedule?.recurrence?.period).toBe(6);expect(a.syntax?.prn?.reason?.coding?.code).toBe("22253000");
  }
 }
 for(const text of ["2 visits at noon as needed for pain","1 bottle as needed for pain","Mix 3 mL with water as needed for pain"]){
  expect(parseSig(text).meta.canonical.course!.stages.flatMap(s=>s.administrations).some(r=>r.amounts?.length)).toBe(false);
 }
});

it("attaches an ungoverned anatomical noun only to an independently scheduled actual medication amount",()=>{
 const source="1 g clean skin BID";
 for(const w of wires(source))expect(importCanonicalCourse(w).stages[0].administrations[0].method?.coding?.length??0).toBe(0);
 for(const w of cold(source)){
  const row=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(x=>x.amounts?.length)!;
  expect(row.target?.coding?.[0]?.code).toBe("181469002");
  // The head's SNOMED coding does not encode its adjective. Re-render each
  // detached result to prove the selected qualification still belongs to it.
  for(const [locale,description] of [["en","clean skin"],["th","ผิวหนังสะอาด"]] as const)
   expect(formatSig(w,"long",{locale,realizationMode:"normalized"})).toContain(description);
  expect(row.amounts[0].quantity).toMatchObject({value:1,unit:"g"});expect(row.route?.coding?.length??0).toBe(0);
  expect(calculateTotalUnits({...days,dosage:w}).totalUnits).toBe(4);
 }
});
