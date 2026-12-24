import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits} from "../src";
const q={from:"2027-01-04",orderedAt:"2027-01-04",durationValue:7,durationUnit:"d" as const,timeZone:"UTC"};
type Wire=Parameters<typeof importCanonicalCourse>[0];
function all(s:string,check:(d:Wire)=>void){const p=parseSig(s);for(const original of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
 const d=JSON.parse(JSON.stringify(original));check(d);for(const locale of ["en","th"] as const){const next=parseSig(formatSig(d,"long",{locale,realizationMode:"normalized"}),{locale});check(next.fhirNext);}
}}
it.each([["Measure 2.5 mL, mix with juice and drink twice daily",2.5,"juice"],["Measure 5 mL then mix with water then drink BID",5,"water"]] as const)("keeps the original portion, vehicle, action order and final patient distinct: %s",(s,value,liquid)=>all(s,d=>{
 const rows=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);expect(rows.flatMap(r=>r.amounts??[]).map(a=>[a.quantity.value,a.quantity.unit])).toEqual([[value,"mL"]]);
 const g=rows.find(r=>r.amounts?.length)!.syntax!.instructionGraph!,a=g.actions,b=g.primaryOwnership!;
 expect(a.map(x=>x.predicate.lemma)).toEqual(["measure","mix","drink"]);expect(a[b.dose!.actionIndex].args[b.dose!.argumentIndex].quantity).toMatchObject({value,unit:"mL"});
 const vehicle=a[1].args.find(x=>x.role==="substance"&&x.relation==="with");expect(vehicle?.conceptId??vehicle?.text).toBe(liquid);expect(vehicle?.quantity).toBeUndefined();
 expect(a[b.administrationActionIndex!].predicate.lemma).toBe("drink");expect(calculateTotalUnits({dosage:d,...q})).toMatchObject({totalUnits:value*14,unit:"mL"});
}));
it.each(["Measure 2.5 mL. Mix with juice and drink twice daily","Measure 2.5 mL or mix with juice and drink twice daily","Measure 2.5 mL, do not mix with juice and drink twice daily","Pour 2 mL into left eye, mix with water and drink twice daily"])("cannot transfer through a different instruction, choice, prohibition or spent portion: %s",s=>{
 const p=parseSig(s);for(const original of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])expect(importCanonicalCourse(JSON.parse(JSON.stringify(original))).stages.flatMap(x=>x.administrations).flatMap(r=>r.amounts??[])).toEqual([]);
});
it("the patient's own amount wins without substituting the earlier measure",()=>all("Measure 5 mL, mix with water and drink 2 mL twice daily",d=>{
 const rows=importCanonicalCourse(d).stages.flatMap(x=>x.administrations);expect(rows.flatMap(r=>r.amounts??[]).map(a=>[a.quantity.value,a.quantity.unit])).toEqual([[2,"mL"]]);expect(calculateTotalUnits({dosage:d,...q})).toMatchObject({totalUnits:28,unit:"mL"});
}));
