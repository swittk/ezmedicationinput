import {expect,it} from "vitest";
import {getMedicationInstructionAction,calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const fresh=<T,>(x:T):T=>JSON.parse(JSON.stringify(x));
function wires(text:string,locale?:string){const p=parseSig(text,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(fresh);}
it.each([
 ["Give 10 mg/kg/day PO",{rate:{value:10,unit:"mg/kg/d"}}],
 ["Give 10 mg/kg/24h PO",{rateRatio:{numerator:{value:10,unit:"mg/kg"},denominator:{value:24,unit:"h"}}}],
 ["Give 2–4 mg/kg/day PO",{rateRange:{low:{value:2,unit:"mg/kg/d"},high:{value:4,unit:"mg/kg/d"}}}],
 ["Give 5 mg/kg/week PO",{rate:{value:5,unit:"mg/kg/wk"}}],
 ["Infuse 2 mg/day",{rate:{value:2,unit:"mg/d"}}]
] as const)("retains an authored total, no visit quantity, and the independent noon administration: %s",(text,expected)=>{
 const q={from:"2026-01-05T00:00:00Z",orderedAt:"2026-01-05T00:00:00Z",timeZone:"UTC",limit:2};
 for(const original of wires(text+". Take 1 tablet at noon.")){
  const labels=["en","th"].map(locale=>({locale,word:formatSig(original,"long",{locale,realizationMode:"normalized"})}));
  for(const wire of [original,...labels.flatMap(({locale,word})=>wires(word,locale))]){
   const ms=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
   const amounts=ms.flatMap(m=>m.amounts??[]);expect(amounts).toHaveLength(2);
   expect(amounts[0]).toMatchObject(expected);expect(amounts[0].quantity).toBeUndefined();
   expect(ms[0].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
   expect(amounts[1].quantity).toMatchObject({value:1,unit:"tab"});
   expect(nextDueDoses(wire,q)).toEqual(["2026-01-05T12:00:00+00:00","2026-01-06T12:00:00+00:00"]);
  }
 }
});
it("uses edited numerator and denominator instead of an old patient preview, but retains an unrelated note",()=>{
 const p=parseSig("Give 10 mg/kg/24h PO"),r5=fresh(p.fhir),r6=fresh(p.fhirNext);
 for(const ratio of [r5[0].doseAndRate![0].rateRatio!,r6.step![0].component![0].doseAndRate![0].rateRatio!]){
  ratio.numerator!.value=9;ratio.denominator!.value=12;
 }
 for(const w of [r5,r6])for(const locale of ["en","th"]){
  const l=formatSig(w,"long",{locale,realizationMode:"normalized"});
  expect(l).not.toContain("10 mg/kg");for(const v of wires(l,locale)){
   expect(importCanonicalCourse(v).stages[0].administrations[0].amounts?.[0]).toMatchObject({rateRatio:{numerator:{value:9,unit:"mg/kg"},denominator:{value:12,unit:"h"}}});
  }
 }
 r5[0].patientInstruction="Use the blue measuring cup";expect(formatSig(r5,"long",{locale:"en",realizationMode:"normalized"})).toContain("Use the blue measuring cup");
});
it("still allocates once when the author actually supplied a count, never from a prohibition or visit unit",()=>{
 for(const w of wires("Give 10 mg/kg/day PO divided into 2 doses.")){
  const m=importCanonicalCourse(w).stages[0].administrations[0];expect(m.amounts?.[0]).toMatchObject({quantity:{value:5,unit:"mg/kg"}});
  expect(m.amounts?.[0].rate).toBeUndefined();expect(m.schedule?.recurrence).toMatchObject({frequency:2,period:1,periodUnit:"d"});
 }
 for(const s of ["Do not take 20 mg/24h","Give 2 doses/day","Wash face; Rate: 5 mg / 24 h"]){
  for(const w of wires(s))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations.flatMap(m=>m.amounts??[]))).toHaveLength(0);
 }
});

it.each([["Take 20 mg/24h",20,24,"h"],["Give 5 mg/week PO",5,1,"wk"],["Take 1 tablet/day",1,1,"d"]] as const)(
 "retains the customary single dose at its original interval when the amount is not a patient-weight total: %s",(s,value,period,unit)=>{
 for(const src of wires(s))for(const w of [src,...["en","th"].flatMap(locale=>wires(formatSig(src,"long",{locale,realizationMode:"normalized"}),locale))]){
  const m=importCanonicalCourse(w).stages[0].administrations[0];expect(m.amounts?.[0].quantity?.value).toBe(value);
  expect(m.amounts?.[0].rate).toBeUndefined();expect(m.schedule?.recurrence).toMatchObject({period,periodUnit:unit});
  expect(calculateTotalUnits({dosage:w,from:"2026-01-05T00:00:00Z",orderedAt:"2026-01-05T00:00:00Z",timeZone:"UTC",durationValue:14,durationUnit:"d"}).totalUnits).toBe(value*(unit==="wk"?2:14));
 }
});

it("requires the actual Method's registered infusion license, not Give/Infuse spelling or a numeric time denominator",()=>{
 const infuse=getMedicationInstructionAction("infuse")!;
 for(const amount of ["40","20–40"]){
  const input="Infuse "+amount+" mg/kg/day", opts={instructionActionMap:{infuse:{...infuse,administrationDurationIntroducers:[]}}};
  expect(parseSig(input,opts).meta.canonical.clauses[0].clinicalQuantity).toMatchObject({status:"incomplete",reviewReason:"incomplete-weight-based-dose"});
  expect(parseSig(input).meta.canonical.clauses[0].clinicalQuantity).toMatchObject({status:"resolved",representation:"rate-quantity"});
 }
 for(const original of wires("Infuse 40 mg/kg/day for 24 hours"))for(const w of [original,...["en","th"].flatMap(locale=>wires(formatSig(original,"long",{locale,realizationMode:"normalized"}),locale))]){
  const m=importCanonicalCourse(w).stages[0].administrations[0];
  expect(m.amounts?.[0]).toMatchObject({rate:{value:40,unit:"mg/kg/d"}});expect(m.amounts?.[0].quantity).toBeUndefined();
  expect(m.schedule?.recurrence).toMatchObject({occurrenceDuration:24,occurrenceDurationUnit:"h"});
 }
 for(const original of wires("Give 10 mg/kg/24h PO"))for(const locale of ["en","th"]){
  const label=formatSig(original,"long",{locale,realizationMode:"normalized"}),clause=parseSig(label,{locale}).meta.canonical.clauses[0];
  expect(clause.clinicalQuantity).toMatchObject({status:"incomplete",reviewReason:"incomplete-weight-based-dose"});expect(clause.dose?.value).toBeUndefined();
 }
});

it.each([
 ["2 mcg/min","ug/min"],["2 mcg/kg/min","ug/kg/min"],["2 U/h","[iU]/h"]
])("shares registered physical numerator identity for %s, preserving the separate runtime and no dose",(term,unit)=>{
 const text="Infuse at "+term+" IV for 15 minutes";
 for(const original of wires(text))for(const w of [original,...["en","th"].flatMap(locale=>wires(formatSig(original,"long",{locale,realizationMode:"normalized"}),locale))]){
  const m=importCanonicalCourse(w).stages[0].administrations[0];
  expect(m.amounts?.[0].rate).toMatchObject({value:2,unit,code:unit,system:"http://unitsofmeasure.org"});
  expect(m.amounts?.[0].quantity).toBeUndefined();
  expect(m.schedule?.recurrence).toMatchObject({occurrenceDuration:15,occurrenceDurationUnit:"min"});
 }
});
it("uses the caller's original registered numerator, not a guess from its written alias",()=>{
 const r=parseSig("Infuse 2 localunit/min IV",{unitMap:{localunit:"mg"}}).fhir[0].doseAndRate?.[0];
 expect(r?.rateQuantity).toMatchObject({value:2,unit:"mg/min",code:"mg/min"});
});
