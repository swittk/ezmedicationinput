import {expect,it} from "vitest";
import {formatSig,importCanonicalCourse,parseSig,projectCanonicalCourse,toFhirR5Dosages} from "../../src";
type Parsed=ReturnType<typeof parseSig>;
function views(p:Parsed){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)) as typeof x);}
it.each([
 ["Instill both eyes 0-2 times per day depending on itchy eyes","40638003",2,undefined,0,2],
 ["Instill 1 drop into the left eye twice daily as needed for itchy eyes","1290031003",undefined,1,2,undefined]
] as const)("keeps the Action's original treatment Site distinct from the indication's ocular finding: %s",(text,target,n,amount,low,high)=>{
 const verify=(wire:ReturnType<typeof views>[number])=>{
  const course=importCanonicalCourse(wire),[m]=course.stages.flatMap(s=>s.administrations);
  expect(m.target?.coding?.[0]).toMatchObject({system:"http://snomed.info/sct",code:target});expect(m.targetCount).toBe(n);
  expect(m.siteSpatialRelation).toBeUndefined();expect(m.asNeeded).toBe(true);
  expect(m.amounts?.[0]?.quantity?.value).toBe(amount);expect(m.schedule?.recurrence?.frequency).toBe(low);expect(m.schedule?.recurrence?.frequencyMax).toBe(high);
  expect(projectCanonicalCourse(course).fhir[0].asNeededFor?.[0].coding?.[0]).toMatchObject({system:"http://snomed.info/sct",code:"74776002"});
 };
 for(const original of views(parseSig(text))){verify(original);for(const locale of ["en","th"] as const){
  const wording=formatSig(original,"long",{locale,realizationMode:"normalized"});for(const fresh of views(parseSig(wording,{locale})))verify(fresh);
 }}
});
