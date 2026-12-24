import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
it.each([
 ["1 tablet PO at noon",null,"26643006"],["1 tablet at noon",null,null],
 ["Take 1 tablet orally at noon","738990001","26643006"],["Mix 1 sachet then drink at noon","738995006","26643006"]
] as const)("normalizes authored quantity and route without promoting either to an unexpressed Method: %s",(source,method,route)=>{
 const p=parseSig(source),original=importCanonicalCourse(p.fhir).stages.flatMap(s=>s.administrations).find(m=>m.amounts?.length)!;
 expect(original.method?.coding?.[0]?.code??null).toBe(method);
 const test=(view:ReturnType<typeof wires>[number])=>{const m=importCanonicalCourse(view).stages.flatMap(s=>s.administrations).filter(m=>m.amounts?.length);
  expect(m).toHaveLength(1);expect(m[0].amounts[0].quantity).toMatchObject({value:1});
  expect(m[0].method?.coding?.[0]?.code??null).toBe(method);if(route)expect(m[0].route?.coding?.[0]?.code).toBe(route);
 };
 const seen=new Set<string>();for(const w of wires(p)){test(w);for(const locale of ["en","th"]){
   const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(seen.has(label))continue;seen.add(label);
   const r=parseSig(label,{locale});expect(r.meta.leftoverText).toBeUndefined();for(const view of wires(r))test(view);
 }}
});

it("a newly supplied structured FHIR dose keeps its neutral direction with or without unrelated patient text",()=>{
 const bare={doseAndRate:[{doseQuantity:{value:2,unit:"g"}}],timing:{repeat:{frequency:2,period:1,periodUnit:"d" as const}}};
 for(const text of [undefined,"Apply a thin layer after review."]){
  const imported=[{...bare,text}];const course=importCanonicalCourse(imported);
  expect(course.stages[0].administrations[0].method).toBeUndefined();
  for(const w of [imported,course]){const label=formatSig(w,"long",{locale:"en",realizationMode:"normalized"});
   expect(label).toMatch(/Use 2 g twice daily/i);if(text)expect(label).toContain(text);
  }
 }
});
