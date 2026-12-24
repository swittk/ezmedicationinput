import {expect,it} from "vitest";
import {evaluateMedicationCondition,parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,registerMedicationLanguagePack,type MedicationLanguagePack} from "../../src";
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

it("persistent and worsening findings preserve their own typed proposition, not a bare state or mandatory repeat",()=>{
 for(const [text,aspect,baseName] of [
  ["If pain persists, take 1 tablet at noon.","persists","pain"],
  ["ถ้ายังปวด กิน 1 เม็ดตอนเที่ยง","persists","pain"],
  ["If itching gets worse, take 2 tablets at noon.","worsens","itching"]
 ] as const)for(const w of tapes(text)){
   const d=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
   expect(d.asNeeded).not.toBe(true);expect(d.predicate).toMatchObject({kind:"state",name:aspect+":"+baseName,wording:{aspect}});
   expect(evaluateMedicationCondition(d.predicate!,{[baseName]:true})).toBeUndefined();
   expect(evaluateMedicationCondition(d.predicate!,{[aspect+":"+baseName]:true})).toBe(true);
   expect(evaluateMedicationCondition(d.predicate!,{[aspect+":"+baseName]:false})).toBe(false);
 }
 for(const w of tapes("Take 1 tablet now. Repeat once every 6 hours if pain persists.")){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(rows.flatMap(r=>r.amounts?.map(a=>a.quantity.value)??[])).toEqual([1]);
   expect(rows.some(r=>r.predicate)).toBe(false);const graphs=rows.map(r=>r.syntax?.instructionGraph).filter(g=>!!g);
   expect(graphs.some(g=>g!.relations?.some(e=>e.condition&&"role" in e.condition&&e.condition.aspect==="persists"&&g!.actions[e.toActionIndex!]?.predicate.lemma==="repeat"))).toBe(true);
 }
});

it("a genuine degree modifies its own original finding without coding the whole qualified concept or weakening an IF",()=>{
 for(const [text,head,graded,name] of [
   ["Take 2 tabs PO q6h PRN severe pain max 8 tablets/day","22253000","severe","pain"],
   ["Take 2 tablets as needed for moderate nausea.","422587007","moderate","nausea"],
   ["รับประทาน 1 เม็ด เมื่อปวดเล็กน้อย","22253000","mild","pain"]
 ] as const){
   const raw=parseSig(text),wires=(p:typeof raw)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w)));
   for(const w of wires(raw))for(const v of [w,...(["en","th"] as const).flatMap(locale=>wires(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale})))]){
    const c=importCanonicalCourse(v),r=c.stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
    expect(r.asNeeded).toBe(true);expect(r.predicate).toBeUndefined();
    const reason=r.syntax?.prn?.reasons?.[0],leaf=reason?.predicate;
    expect(reason?.coding).toBeUndefined();expect(leaf&&"role" in leaf&&leaf.components?.[0]?.coding?.code).toBe(head);
    expect(leaf&&"role" in leaf&&leaf.components?.[1]?.role).toBe("qualifier");
    expect(formatSig(c,"long",{locale:"en",realizationMode:"normalized"}).toLowerCase()).toContain(graded+" "+name);
    if(graded==="severe"){expect(r.schedule?.recurrence).toMatchObject({period:6,periodUnit:"h"});expect(r.limits?.[0]).toMatchObject({amount:{value:8},period:{value:1,unit:"d"}});}
   }
 }
 for(const w of tapes("If severe pain, take 1 tablet at noon.")){
   const r=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
   expect(r.asNeeded).not.toBe(true);expect(r.predicate).toMatchObject({kind:"state",name:"severe pain"});
   expect(evaluateMedicationCondition(r.predicate!,{pain:true})).toBeUndefined();
 }
 expect(parseSig("If severe blorz, take 1 tablet.").meta.canonical.course!.stages.flatMap(s=>s.administrations).some(r=>r.amounts?.length)).toBe(false);
});


it("a finite finding clause owns the IF, never a second independent tablet or a diagnosis inferred from an arbitrary verb",()=>{
 const day={...base,durationValue:2},wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>structuredClone(w));
 for(const [clause,code] of [["it itches","418363000"],["it aches","22253000"],["it burns","90673000"]]){
  const raw=parseSig("Take 1 tablet at noon if "+clause+". Take 2 tablets at 08:00.");
  expect(raw.meta.leftoverText).toBeFalsy();
  for(const w of wires(raw))for(const x of [w,...(["en","th"] as const).flatMap(locale=>wires(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale})))]){
   const rows=importCanonicalCourse(x).stages.flatMap(s=>s.administrations).filter(r=>r.amounts?.length);
   expect(rows.map(r=>r.amounts![0].quantity.value)).toEqual([1,2]);expect(rows[0].predicate).toMatchObject({kind:"state",finding:{code}});
   expect(rows[0].asNeeded).not.toBe(true);expect(rows[1].predicate).toBeUndefined();
   for(const [present,total] of [[true,6],[false,4]] as const)expect(calculateTotalUnits({...day,dosage:x,evaluateCondition:p=>{
    expect(p).toMatchObject({kind:"state",finding:{code}});return present;
   }}).totalUnits).toBe(total);
  }
 }
 for(const s of ["If it fever, take 1 tablet.","If it blorzes, take 1 tablet."])expect(parseSig(s).meta.canonical.course!.stages.flatMap(s=>s.administrations).some(r=>r.amounts?.length)).toBe(false);
 expect(parseSig("May cause it itches.").meta.leftoverText).toBeTruthy();
});

it("custom finite propositions are governed by their original terminology registration, not a stock homograph",()=>{
 const changed={symptomMap:{itching:{coding:{system:"urn:clinic",code:"itch-alt"},text:"clinic itch",finiteClauses:{en:["it tingles"]}}}};
 const check=(text:string)=>parseSig(text,changed).meta.canonical.course!.stages.flatMap(s=>s.administrations).find(r=>r.predicate)?.predicate;
 expect(check("If it tingles, take 1 tablet.")).toMatchObject({kind:"state",finding:{system:"urn:clinic",code:"itch-alt"}});
 expect(check("If it itches, take 1 tablet.")).toBeUndefined();
});
