import {expect,it} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,registerMedicationLanguagePack,type MedicationLanguagePack} from "../../src";
const from="2027-01-04T00:00:00Z",base={from,orderedAt:from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function tapes(s:string){const p=parseSig(s),c=p.meta.canonical.course!;return [p,...(["en","th"] as const).map(locale=>
 parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))].flatMap(p=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>structuredClone(w)));}
it("an actual registered state can own its own retrospective quantity while the independent prescription stays q6h PRN",()=>{
 for(const body of ["you experience vomiting 3 times in the past 24 hours","there is nausea 2 times over the previous 12 hours",
  "the patient is experiencing vomiting 3 times in the past 24 hours","rash develops 2 episodes per day"])
 for(const dosage of tapes("Take 1 tablet every 6 hours if "+body+".")){
  const r=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
  expect(r.asNeeded).toBe(true);expect(r.syntax?.prn?.reasons?.[0].predicate?.text).toBe(body);expect(r.schedule?.recurrence?.period).toBe(6);
  expect(r.schedule?.recurrence?.countMax).toBeUndefined();expect(calculateTotalUnits({...base,dosage})).toMatchObject({totalUnits:28,quantityKind:"maximum"});
 }
});
it("a state/symptom inside an actual guard keeps the original coded finding and onset rather than replacing it with another finding",()=>{
 for(const [s,code,onset] of [["If you have a fever, take 1 tablet at noon.","386661006",false],
   ["If rash develops, take 1 tablet at noon.","271807003",true]] as const){
  for(const dosage of tapes(s)){const c=importCanonicalCourse(dosage),r=c.stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
   expect(r.asNeeded).not.toBe(true);expect(r.predicate).toMatchObject({kind:"state",finding:{code}});
   if(onset){expect(formatSig(c,"long",{locale:"en",realizationMode:"normalized"}).toLowerCase()).toContain("rash develops");
     expect(formatSig(c,"long",{locale:"th",realizationMode:"normalized"})).toContain("เกิดผื่น");}
  }
 }
});
it("an unrelated term or another unclosed subject cannot supply the finite predicate or a synthetic finding",()=>{
 for(const s of ["If you experience an unknown syringe, take 1 tablet at noon.","If you have you have fever, take 1 tablet at noon."]){
  const rows=parseSig(s).meta.canonical.course!.stages.flatMap(s=>s.administrations);expect(rows.some(r=>r.predicate?.kind==="state"&&r.predicate.finding)).toBe(false);
 }
});
it("an independent language pack can register the genuine finite form; replacing that registration removes only that source",()=>{
 const locale="qsf",base:MedicationLanguagePack={locale,lexicon:{tokenization:"surface-words",words:[]},rendering:{words:[{field:"method",forms:[]},{field:"quantity",digits:true},{field:"unit",forms:{}}]}};
 const s="If zinta fever, take 1 tablet at noon.",observes=()=>parseSig(s,{locale}).meta.canonical.course!.stages.flatMap(s=>s.administrations).some(r=>r.predicate?.kind==="state"&&r.predicate.finding?.code==="386661006");
 registerMedicationLanguagePack(base);expect(observes()).toBe(false);
 registerMedicationLanguagePack({...base,findingStateForms:[{surface:"zinta",direction:"before",requiredGap:true}]});expect(observes()).toBe(true);
 registerMedicationLanguagePack(base);expect(observes()).toBe(false);
});
