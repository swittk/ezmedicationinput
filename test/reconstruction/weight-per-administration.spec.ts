import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const wires=(s:string)=>{const p=parseSig(s);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]};
it("attaches only an original per-administration weight unit to the selected medication; cadence and course remain separate",()=>{
 for(const w of wires("Give 10 mg/kg/dose PO q8h x 5 days"))for(const v of [w,...(["en","th"] as const).flatMap(locale=>wires(formatSig(w,"long",{locale,realizationMode:"normalized"})))]){
  const as=importCanonicalCourse(v).stages.flatMap(x=>x.administrations);const m=as.find(x=>x.amounts?.length)!;
  expect(m.amounts![0].quantity).toMatchObject({value:10,unit:"mg/kg"});expect(m.amounts![0].rate).toBeUndefined();expect(m.route?.coding?.[0].code).toBe("26643006");
  expect(m.schedule?.recurrence).toMatchObject({period:8,periodUnit:"h",courseLength:{value:5}});
 }
});
it.each(["Infuse 10 mg/kg/dose/h","Give 10 mg/kg/visit","Give 10 mg/kg/day","Give 10 tablets/kg/dose"])("does not erase an unlicensed denominator: %s",s=>{
 for(const w of wires(s))for(const m of importCanonicalCourse(w).stages.flatMap(x=>x.administrations))for(const a of m.amounts??[]){
  expect(a.quantity).not.toMatchObject({value:10,unit:"mg/kg"});expect(a.rate).toBeUndefined();
 }
});
