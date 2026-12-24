import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,projectCanonicalCourse,toFhirR5Dosages,nextDueDoses,evaluateMedicationCondition,type FhirR6Dosage,FhirPeriodUnit} from "../../src";
const from="2027-01-04T00:00:00Z",q={orderedAt:from,from,timeZone:"UTC",limit:1,frequencyDefaults:{byFrequency:{"freq:1/d":["08:00"]}}};
function imported(text:string,expected:boolean){const component:FhirR6Dosage={timing:{repeat:{frequency:1,period:1,periodUnit:FhirPeriodUnit.Day}},doseAndRate:[{doseQuantity:{value:1,unit:"tab"}}],condition:[{
 code:{coding:[{system:"http://hl7.org/fhir/CodeSystem/dosage-condition-code",code:"problem-presents"}]},
 details:{text:"Pain",coding:[{system:"http://snomed.info/sct",code:"22253000",display:"Pain"}]},operation:"eq",valueBoolean:expected,text}]};
 const c=importCanonicalCourse({step:[{component:[component]}]}),p=projectCanonicalCourse(c);return [c,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
const fresh=<T>(x:T):T=>JSON.parse(JSON.stringify(x));
it.each([["Severe pain",true],["Severe pain is absent",false],["Severe pain is absent",true],["Severe pain",false]] as const)("retains the external degree independently of original or edited Boolean: %s %s",(text,expected)=>{
 for(const w of imported(text,expected)){const original=importCanonicalCourse(fresh(w)).stages[0].administrations[0].predicate;
  expect(original).toMatchObject({kind:"state",name:"Pain",expected,text});
  for(const locale of ["en","th"]){const label=formatSig(fresh(w),"long",{locale,realizationMode:"normalized"});expect(label).toContain("Severe pain");
   const p=parseSig(label,{locale});expect(p.meta.leftoverText).toBeFalsy();
   for(const raw of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){const detached=fresh(raw),m=importCanonicalCourse(detached).stages[0].administrations[0];
    expect(m.amounts?.[0]?.quantity).toMatchObject({value:1,unit:"tab"});expect(m.predicate).toMatchObject({kind:"state",expected,name:"severe pain",finding:{code:"22253000"}});
    expect(evaluateMedicationCondition(m.predicate!,{Pain:true})).toBeUndefined();
    for(const observed of [true,false]){const due=nextDueDoses(detached,{...q,evaluateCondition:c=>evaluateMedicationCondition(c,{"severe pain":observed})});
     expect(due.length).toBe(observed===expected?1:0);}
   }
  }
 }
});
it.each(["severe pain absent","not severe pain","no severe pain","ไม่ปวดรุนแรง"])("the original local negation cannot turn the coded state positive: %s",phrase=>{
 const p=parseSig("Take 1 tablet at noon only if "+phrase+".");
 expect(p.meta.leftoverText).toBeFalsy();expect(p.meta.canonical.course!.stages[0].administrations[0].predicate).toMatchObject({kind:"state",name:"severe pain",expected:false});
});
