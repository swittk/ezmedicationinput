import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
function fresh(s:string){const raw=wires(s),labels=new Map<string,string>();for(const x of raw)for(const locale of ["en","th"])labels.set(formatSig(x,"long",{locale,realizationMode:"normalized"}),locale);return [...raw,...Array.from(labels,([s,l])=>wires(s,l)).flat()];}
it.each(["Give 2 mg/kg into the vein at noon","ให้ครั้งละ 2 mg/kg เข้าหลอดเลือดดำ ทันที ครั้งเดียว."])("retains the physical per-weight amount and the governed compartment route: %s",s=>{
 for(const w of fresh(s)){const a=importCanonicalCourse(w).stages.flatMap(t=>t.administrations).filter(a=>a.amounts?.length);
  expect(a).toHaveLength(1);expect(a[0].amounts?.[0].quantity).toMatchObject({value:2,unit:"mg/kg"});
  expect(a[0].route?.coding?.[0]?.code).toBe("47625008");expect(a[0].target?.coding?.[0]?.code).toBe("181367001");}
});
it("keeps the patient-mass denominator and explicit runtime when an infusion is actually specified",()=>{
 for(const w of fresh("Infuse 2 mg/kg IV over 1 hour")){const a=importCanonicalCourse(w).stages.flatMap(t=>t.administrations).filter(x=>x.amounts?.length);
  expect(a).toHaveLength(1);expect(a[0].amounts?.[0].quantity).toMatchObject({value:2,unit:"mg/kg"});expect(a[0].route?.coding?.[0]?.code).toBe("47625008");
  expect(a[0].schedule?.recurrence).toMatchObject({occurrenceDuration:1,occurrenceDurationUnit:"h"});}
});
it.each(["Give 2 mg/kg on the vein","Give 1 tablet into the vein"])("does not infer injection from either a surface or a discrete tablet: %s",s=>{
 for(const w of wires(s))expect(importCanonicalCourse(w).stages.flatMap(x=>x.administrations).find(a=>a.amounts?.length)?.route?.coding?.[0]?.code).not.toBe("47625008");
});
