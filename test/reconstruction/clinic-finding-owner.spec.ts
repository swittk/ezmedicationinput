import {expect,it} from "vitest";
import {parseSig,parseSigAsync,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,evaluateMedicationCondition} from "../../src";
import type {ParseOptions} from "../../src/types";
const order="2027-01-04T00:00:00Z",q={orderedAt:order,from:order,timeZone:"UTC",durationValue:1,durationUnit:"d" as const};
function wires(v:ReturnType<typeof parseSig>){return [v.meta.canonical.course!,v.fhir,v.fhirNext,toFhirR5Dosages(v.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);}
const term={text:"Zorbix",coding:{system:"urn:clinic",code:"Z"},i18n:{en:"the clinic symptom",th:"อาการเฉพาะ"},conditionI18n:{en:"the clinic symptom is present",th:"มีอาการเฉพาะ"}};
const options:ParseOptions={symptomMap:{zorbix:term}};
it("publishes the clinic’s original finite wording with the positive or signed owner, not the stock name",async()=>{
 for(const [input,negative] of [["Take 1 tablet at noon when the patient has Zorbix.",false],["Do not take 3 tablets when the patient has Zorbix. Take 1 tablet at noon.",true]] as const){
  for(const parsed of [parseSig(input,options),await parseSigAsync(input,options)])for(const w of wires(parsed)){
   for(const locale of ["en","th"] as const){
    const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
    // Positive and negative labels may keep the original language surface,
    // but a translated clinical guard must select the clinic’s full finite form.
    if(locale==="th")expect(label).toContain(term.conditionI18n.th);
    for(const x of [w,...wires(parseSig(label,{...options,locale}))]){
      const rows=importCanonicalCourse(x).stages.flatMap(s=>s.administrations),m=rows.find(a=>a.amounts?.some(z=>z.quantity?.value===1))!;
      const quantity=(fact:boolean)=>calculateTotalUnits({...q,dosage:x,evaluateCondition:c=>evaluateMedicationCondition(c,{zorbix:fact})}).totalUnits;
      if(negative){
        expect(m.predicate).toBeUndefined();
        expect(rows.some(a=>a.syntax?.instructionGraph?.relations?.some(r=>r.condition&&"role" in r.condition&&r.condition.coding?.code==="Z"&&r.condition.coding?.system==="urn:clinic"))).toBe(true);
        expect(quantity(false)).toBe(1);expect(quantity(true)).toBe(1);
      }else{
        expect(m.predicate).toMatchObject({kind:"state",finding:{system:"urn:clinic",code:"Z"}});expect(quantity(false)).toBe(0);expect(quantity(true)).toBe(1);
      }
    }
   }
  }
 }
});
it("does not strip an aspect-looking word from an exact local finding or need the terminology map at detached display time",()=>{
 const opts:ParseOptions={symptomMap:{"zorbix persists":{text:"Zorbix persists",coding:{system:"urn:clinic",code:"ZP"},i18n:{th:"อาการพิเศษยังอยู่"}}}};
 for(const w of wires(parseSig("Take 1 tablet at noon if Zorbix persists.",opts))){
  for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(locale==="th")expect(label).toContain("อาการพิเศษยังอยู่");
   for(const x of wires(parseSig(label,{...opts,locale})))expect(importCanonicalCourse(x).stages[0].administrations[0].predicate).toMatchObject({kind:"state",name:"zorbix persists",finding:{system:"urn:clinic",code:"ZP"}});
  }
 }
});
it("two configured findings with the same external code do not borrow each other's patient-state key",()=>{
 const opts:ParseOptions={symptomMap:{"after exercise":{text:"exertional Zorbix",coding:{system:"urn:clinic",code:"Z"},i18n:{th:"อาการหลังออกกำลัง"}},"after bathing":{text:"bathing Zorbix",coding:{system:"urn:clinic",code:"Z"},i18n:{th:"อาการหลังอาบน้ำ"}}}};
 for(const w of wires(parseSig("Take 1 tablet at noon if exertional Zorbix.",opts)))for(const locale of ["en","th"] as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const x of wires(parseSig(label,{...opts,locale}))){
   const amount=(exercise:boolean,bathing:boolean)=>calculateTotalUnits({...q,dosage:x,evaluateCondition:c=>evaluateMedicationCondition(c,{"after exercise":exercise,"after bathing":bathing})}).totalUnits;
   expect(amount(false,true)).toBe(0);expect(amount(true,false)).toBe(1);
  }
 }
});

it("the genuine Need keeps the original clinic code on both localized aliases and distinct PRN-specific overrides",async()=>{
 const specific={...term,coding:{system:"urn:clinic/prn",code:"per-request"},aliases:[term.text!],i18n:term.i18n};
 for(const [opts,expected] of [[options,"Z"],[{...options,prnReasonMap:{indication:specific}},"per-request"]] as const){
  for(const p of [parseSig("Take 1 tablet at noon as needed for Zorbix.",opts),await parseSigAsync("Take 1 tablet at noon as needed for Zorbix.",opts)])for(const w of wires(p)){
   for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});expect(label).toContain(term.i18n[locale]);
    for(const x of [w,...wires(parseSig(label,{...opts,locale}))]){const a=importCanonicalCourse(x).stages[0].administrations[0];
     expect(a.amounts[0]?.quantity?.value).toBe(1);expect(a.asNeeded).toBe(true);expect(a.predicate).toBeUndefined();
     expect(a.syntax?.prn?.reasons?.[0]?.coding?.code).toBe(expected);
     expect(calculateTotalUnits({...q,dosage:x})).toMatchObject({totalUnits:1,quantityKind:"maximum"});
    }
   }
  }
 }
});
