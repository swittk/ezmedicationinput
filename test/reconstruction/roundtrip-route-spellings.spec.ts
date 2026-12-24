import {it,expect} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,nextDueDoses,calculateTotalUnits} from "../../src";
const q={from:"2027-01-04T00:00Z",orderedAt:"2027-01-04T00:00Z",timeZone:"UTC",limit:2};
const wires=(s:string,locale:string,opts={})=>{const p=parseSig(s,{...opts,locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>JSON.parse(JSON.stringify(v)));};
it("keeps a bilateral undosed original across both generated wording modes; do not dispense it",()=>{
 const raw="Instill both eyes 0-2 times per day depending on itchy eyes.";
 const check=(w:any)=>{const [m]=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.route?.coding?.[0]?.code).toBe("54485002");expect(m.target?.coding?.[0]?.code).toBe("40638003");expect(m.amounts?.length??0).toBe(0);expect(m.asNeeded).toBe(true);expect(m.schedule?.recurrence?.frequencyMax).toBe(2);expect(()=>calculateTotalUnits({...q,dosage:w,durationValue:2,durationUnit:"d"})).toThrow(/dose|quantity/i);};
 for(const v of wires(raw,"en")){check(v);for(const locale of ["en","th"])for(const mode of ["normalized","roundtrip"] as const)for(const w of wires(formatSig(v,"long",{locale,realizationMode:mode}),locale))check(w);}
});
it.each([["ophthalmic","54485002"],["otic","10547007"],["intravitreal","418401004"]])("accepts the same registered explicit original %s phrase that the writer emits",(word,code)=>{
 for(const v of wires("Give 1 drop via "+word+" route at noon.","en")){const [m]=importCanonicalCourse(v).stages.flatMap(s=>s.administrations);expect(m.amounts?.[0]?.quantity.value).toBe(1);expect(m.route?.coding?.[0]?.code).toBe(code);expect(nextDueDoses(v,q)[0]).toMatch(/T12:00:00/);}
});
it("honors an explicit caller's route vocabulary and does not create a drug from a Route alone",()=>{
 const s="Give 1 drop via ophthalmic route at noon.";
 for(const w of wires(s,"en",{routeMap:{"via ophthalmic route":"10547007"}}))expect(importCanonicalCourse(w).stages[0].administrations[0].route?.coding?.[0]?.code).toBe("10547007");
 for(const w of wires("via ophthalmic route","en"))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(a=>a.amounts?.length)).toBe(false);
});
