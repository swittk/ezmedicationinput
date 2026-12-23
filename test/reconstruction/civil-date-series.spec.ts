import {expect,it} from "vitest";import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const wire=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
const points=["2027-01-02","2027-01-03"];
it.each([
 ["en","Take 2 tablets on 2027-01-02 and 2027-01-03.","and"],["en","Take 2 tablets on 2027-01-02 or 2027-01-03.","or"],
 ["en","On 2027-01-02 and 2027-01-03, take 2 tablets.","and"],["en","On 2027-01-02 or 2027-01-03, take 2 tablets.","or"],
 ["th","กิน 2 เม็ด วันที่ 2027-01-02 และ 2027-01-03","and"],["th","กิน 2 เม็ด วันที่ 2027-01-02 หรือ 2027-01-03","or"]
] as const)("carries the actual dates, amount and conjunction in %s: %s",(lang,src,op)=>{
 function check(w:any){const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(m.map(r=>r.amounts!.map(a=>a.quantity.value))).toEqual(op==="and"?[[2]]:[[2],[2]]);
  expect(m.map(r=>r.schedule?.explicitEvents)).toEqual(op==="and"?[points]:points.map(x=>[x]));
  expect(m.map(r=>!!r.choice)).toEqual(op==="and"?[false]:[true,true]);
  for(const a of m)expect(a.schedule?.recurrence?.clocks?.length??0).toBe(0);
  if(op==="or"){expect(m[0].choice!.groupId).toBe(m[1].choice!.groupId);expect(m[0].choice!.branchId).not.toBe(m[1].choice!.branchId);}}
 const p=parseSig(src,{locale:lang});expect(p.meta.leftoverText).toBeFalsy();
 for(const w of wire(p)){check(w);for(const l of ["en","th"]){const text=formatSig(w,"long",{locale:l,realizationMode:"normalized"}),fresh=parseSig(text,{locale:l});
 expect(fresh.meta.leftoverText,text).toBeFalsy();for(const q of wire(fresh))check(q);}}
});
it.each(["Take 2 tablets from 2027-01-02 or through 2027-01-03.","Take 2 tablets on 2027-01-02 or after 2027-01-03."])("does not turn unlike civil bounds into a choice of two visits: %s",src=>{
 for(const w of wire(parseSig(src))){const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(m.filter(a=>a.choice&&a.schedule?.explicitEvents?.length)).toEqual([]);}});
