import {expect,it} from "vitest";
import {getMedicationInstructionAction,type ParseOptions,parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,nextDueDoses} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:4,frequencyDefaults:{byFrequency:{"freq:2/d":["09:00","17:00"]}}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
it.each([
 ["Gargle 10 mL for 30 seconds twice daily then spit.","gargle",30,"s",true],
 ["Gargle 10 mL for 30 seconds then spit twice daily.","gargle",30,"s",true],
 ["Swish 10 mL twice daily for 30 seconds then spit.","swish",30,"s",true],
 ["Rinse mouth 10 mL for 2 minutes twice daily.","rinse_mouth",2,"min",false]
] as const)("keeps the original contact duration with the measured oral action, not the course or a flow: %s",(s,head,n,u,spit)=>{
 const check=(w:any)=>{
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const fs=a.flatMap(x=>x.syntax?.instructionGraph?.actions??[]),f=fs.find(f=>f.predicate.lemma===head);
  expect(f?.args.find(x=>x.role==="amount")?.quantity).toMatchObject({value:10,unit:"mL"});
  expect(f?.args.filter(x=>x.role==="duration")).toMatchObject([{relation:"for",quantity:{value:n,unit:u}}]);
  expect(fs.some(x=>x.predicate.semanticClass==="expel")).toBe(spit);
  for(const r of a)for(const d of r.amounts??[])expect(d.rateRatio??d.rate??d.rateRange).toBeUndefined();
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:40,unit:"mL"});
  expect(nextDueDoses(w,q).map(x=>x.slice(11,16))).toEqual(["09:00","17:00","09:00","17:00"]);
 };
 for(const w of wires(parseSig(s))){check(w);for(const locale of ["en","th"]){const text=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const d of wires(parseSig(text,{locale})))check(d);}}
});
it("a nondosing rinse remains care and a civil course is not contact time",()=>{
 for(const w of wires(parseSig("Swish 1 tablet twice daily.")))expect(importCanonicalCourse(w).stages.some(s=>s.administrations.some(x=>x.amounts?.length))).toBe(false);
 for(const w of wires(parseSig("Rinse mouth. Take 1 tablet at noon."))){
  expect(calculateTotalUnits({...q,dosage:w})).toMatchObject({totalUnits:2,unit:"tab"});
 }
 for(const w of wires(parseSig("Gargle 10 mL twice daily for 3 days."))){
  expect(calculateTotalUnits({...q,durationValue:7,dosage:w})).toMatchObject({totalUnits:60,unit:"mL"});
 }
});

it("does not spread a merely local clock, guard, or elapsed reference across the contact regimen",()=>{
 for(const t of ["at noon","if dizzy","after surgery","after 30 minutes"]){
  const p=parseSig("Gargle 10 mL for 30 seconds then spit "+t+".");
  for(const w of wires(p)){
   expect(nextDueDoses(w,q)).toEqual([]);
   const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   const fs=a.flatMap(x=>x.syntax?.instructionGraph?.actions??[]);
   expect(fs.some(f=>f.predicate.semanticClass==="expel")).toBe(true);
   expect(fs.find(f=>f.predicate.lemma==="gargle")?.args.find(x=>x.role==="amount")?.quantity?.value).toBe(10);
  }
 }
});

it("never assigns the independent treatment's cadence to the original rinse, or a disposal's cadence to a tablet",()=>{
 const rows=(s:string)=>wires(parseSig(s)).map(w=>importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length)
  .map(a=>[a.amounts?.[0]?.quantity?.value,a.schedule?.recurrence?.frequency??null]));
 for(const r of rows("Gargle 10 mL for 30 seconds then spit. Take 2 tablets twice daily."))expect(r).toEqual([[10,null],[2,2]]);
 for(const r of rows("Take 1 tablet then spit twice daily."))expect(r).toEqual([[1,null]]);
});

it.each([["cleanse",true,true],["prepare",true,false],["cleanse",false,false],["prepare",false,false]] as const)(
 "uses the actual caller's selected contact and dose rights, not the surface label: %s/%s",(semanticClass,definesDose,expected)=>{
  const stock=getMedicationInstructionAction("swish")!;
  const opts:ParseOptions={instructionActionMap:{tubsoak:{...stock,code:"tubsoak",display:"Tubsoak",i18n:{en:"Tubsoak",th:"ทับโซก"},
    localeAliases:{en:["tubsoak"],th:["ทับโซก"]},aliases:["tubsoak","ทับโซก"],semanticClass,definesDose}}};
  for(const s of ["Tubsoak 10 mL for 30 seconds twice daily","ทับโซก 10 มิลลิลิตร นาน 30 วินาที วันละ 2 ครั้ง"]){
   for(const w of wires(parseSig(s,opts))){
    const doses=importCanonicalCourse(w).stages.flatMap(x=>x.administrations.flatMap(a=>a.amounts??[]));
    expect(doses.map(a=>a.quantity?.value)).toEqual(expected?[10]:[]);
    if(expected)expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(40);
   }
  }
 });
