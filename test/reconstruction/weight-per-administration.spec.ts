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

it.each([["Give 30 mg/kg/day divided into 3 doses by mouth",10,3,undefined],["Give 40 mg/kg/day divided into 2 doses PO for 7 days",20,2,7],["Give 40 mg/kg/day by mouth divided into 2 doses for 7 days",20,2,7]] as const)("division refines its own still-open administration, including a later route or course: %s",(source,value,freq,days)=>{
 for(const w of wires(source))for(const v of [w,...(["en","th"] as const).flatMap(locale=>wires(formatSig(w,"long",{locale,realizationMode:"normalized"})))]){const m=importCanonicalCourse(v).stages.flatMap(s=>s.administrations).find(a=>a.amounts?.length);expect(m?.amounts?.[0]?.quantity).toMatchObject({value,unit:"mg/kg"});expect(m?.route?.coding?.[0].code).toBe("26643006");expect(m?.schedule?.recurrence).toMatchObject({frequency:freq,period:1,periodUnit:"d"});expect(m?.schedule?.recurrence?.courseLength?.value).toBe(days);}
});
it.each(["Give 30 mg/kg/day divided into 2 or 3 doses", "Give 30 mg/kg/day divided into 2 to 3 doses", "Give 30 mg/kg/day divided into 3 doses every 12 hours"])("never turns a range, alternative or conflicting frequency into an administered fixed dose: %s",s=>{for(const w of wires(s))expect(importCanonicalCourse(w).stages.flatMap(st=>st.administrations).flatMap(m=>m.amounts??[]).some(a=>a.quantity?.value!==undefined)).toBe(false);});

it.each(["Give 30 mg/day divided into 3 doses divided into 2 doses daily","Give 30 mg/day in 3 doses daily divided into 2 doses","Infuse 5 mg/h divided into 2 doses daily"])("a selected flow or already allocated per-dose value is not another unpartitioned total: %s",s=>{
 for(const w of wires(s))for(const m of importCanonicalCourse(w).stages.flatMap(st=>st.administrations))for(const a of m.amounts??[])expect([5,2.5]).not.toContain(a.quantity?.value);
});
it("a separate stated quantity can independently be divided",()=>{
 for(const w of wires("Give 30 mg/day in 3 doses. Take 20 mg daily divided into 2 doses.")){
  const ms=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
  expect(ms.map(m=>[m.amounts?.[0]?.quantity?.value,m.schedule?.recurrence?.frequency])).toEqual([[10,3],[10,2]]);
 }
});

it("a later expressly retimed phase inherits the allocated 10 mg, never the source total or a pure flow",()=>{
 for(const w of wires("Give 30 mg/day divided into 3 doses by mouth for 2 days then twice daily for 3 days")){
  const c=importCanonicalCourse(w);expect(c.stages.flatMap(st=>st.administrations).map(a=>[a.amounts?.[0]?.quantity?.value,a.schedule?.recurrence?.frequency])).toEqual([[10,3],[10,2]]);
 }
 for(const w of wires("Infuse 5 mg/h daily for 2 days then twice daily for 3 days"))
  expect(importCanonicalCourse(w).stages.flatMap(st=>st.administrations).some(a=>a.amounts?.some(x=>x.quantity?.value===5))).toBe(false);
});
