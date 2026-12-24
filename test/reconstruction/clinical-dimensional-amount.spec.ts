import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,toDosageDetails,nextDueDosesDetailed,calculateTotalUnits} from "../../src/index";
function members(text:string){
 const p=parseSig(text);
 return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(c=>importCanonicalCourse(c).stages.flatMap(s=>s.administrations));
}
it.each([
 ["Give 20 mg in 500 mL over 4 hours",20,"mg",500,4],
 ["Infuse 500 mL over 2 hours",500,"mL",500,2],
 ["Give 10 mg in 250 mL over 30 minutes",10,"mg",250,30]
] as const)("preserves the true active dose, carrier and authored occurrence duration: %s",(text,active,unit,volume,time)=>{
 const u=time===30?"min":"h";
 for(const ms of members(text)){
  const amounts=ms.flatMap(m=>m.amounts??[]);expect(amounts).toHaveLength(1);
  expect(amounts[0].quantity).toMatchObject({value:active,unit});
  expect(amounts[0].rateRatio).toMatchObject({numerator:{value:volume,unit:"mL"},denominator:{value:time,unit:u}});
  expect(ms.find(m=>m.amounts?.length)?.schedule?.recurrence).toMatchObject({occurrenceDuration:time,occurrenceDurationUnit:u});
 }
});
it.each(["Mix 20 mg in 500 mL over 4 hours","Take 20 mg in 500 mL over 4 hours","Infuse 1 tablet in 500 mL over 4 hours","Infuse 20 mg in 500 mg over 4 hours","Infuse 20 mg in 500 mL over 1 to 2 hours"])("does not invent a point infusion from an incompatible head, numerator, vehicle or runtime: %s",text=>{
 for(const ms of members(text))for(const m of ms)for(const a of m.amounts??[]) expect(a.rateRatio).toBeUndefined();
});
it("keeps the independently measured medicine out of the compound infusion",()=>{
 for(const ms of members("Give 20 mg in 500 mL over 4 hours. Take 2 tablets at noon.")){
  const values=ms.flatMap(m=>m.amounts??[]);
  expect(values).toHaveLength(2);expect(values[0].quantity).toMatchObject({value:20,unit:"mg"});expect(values[1].quantity).toMatchObject({value:2,unit:"tab"});expect(values[1].rateRatio).toBeUndefined();
 }
});

it.each([["Give 20 mg in 500 mL over 4 hours",20,"mg",500,4],["Infuse 500 mL over 2 hours",500,"mL",500,2]] as const)(
 "reopens all four actual carriers' own English and Thai labels, keeping active drug, fluid rate and distinct elapsed runtime: %s",(text,active,unit,volume,time)=>{
 const prior=parseSig(text);
 for(const input of [prior.meta.canonical.course!,prior.fhir,prior.fhirNext,toFhirR5Dosages(prior.fhirNext)])
  for(const locale of ["en","th"]){const label=formatSig(input,"long",{locale,realizationMode:"normalized"});for(const ms of members(label)){
   const as=ms.flatMap(m=>m.amounts??[]);expect(as).toHaveLength(1);expect(as[0].quantity).toMatchObject({value:active,unit});
   expect(as[0].rateRatio).toMatchObject({numerator:{value:volume,unit:"mL"},denominator:{value:time,unit:"h"}});
   expect(ms[0].schedule?.recurrence).toMatchObject({occurrenceDuration:time,occurrenceDurationUnit:"h"});
  }}
});
it("does not manufacture a runtime from a labelled ratio nor replace a different explicit one",()=>{
 for(const [source,elapsed] of [["Give 20 mg; Rate: 500 mL / 4 h",undefined],["Give 20 mg over 2 hours; Rate: 500 mL / 4 h",2]] as const){
  for(const ms of members(source)){
   const a=ms.flatMap(m=>m.amounts??[])[0];expect(a.quantity).toMatchObject({value:20,unit:"mg"});expect(a.rateRatio?.denominator).toMatchObject({value:4,unit:"h"});
   expect(ms[0].schedule?.recurrence?.occurrenceDuration).toBe(elapsed);
  }
 }
});

import {requireLexicalWork,checkLexicalWork} from "../../src/composition/lexical-equations";
import {dimensionalGrammar} from "../../src/composition/grammar/dimensional/certified";
import {magnitudeGrammar} from "../../src/composition/grammar/quantity/magnitude";
import {unitGrammar} from "../../src/composition/grammar/quantity/unit";
it("certifies real registered dimensional words and projects original measured unit/precision without eager callbacks",()=>{
 const words=requireLexicalWork(dimensionalGrammar);
 expect(words.ports.map(p=>p.id).sort()).toEqual(["dimensional.in","dimensional.runtime-governor","dimensional.rate-label","dimensional.rate-per","dimensional.rate-marker","dimensional.carrier-volume-label"].sort());
 for(const p of requireLexicalWork({lexicalPorts:[...magnitudeGrammar.lexicalPorts,...unitGrammar.lexicalPorts]}).ports)expect(p.activeProjectionSteps).toBeGreaterThan(0);
});

it.each(["Infuse 500 mL IV over 2 hours","Infuse IV 500 mL over 2 hours","Infuse 500 mL over 2 hours IV","Infuse 500 mL IV every 8 hours over 2 hours"])("attaches elapsed time to the same measured Action regardless of its already filled Route and cadence: %s",text=>{
 for(const ms of members(text)){const m=ms.find(m=>m.amounts?.length)!;
  expect(m.route?.coding?.[0]?.code).toEqual("47625008");expect(m.amounts?.[0].quantity?.value).toEqual(500);
  expect(m.amounts?.[0].rateRatio?.denominator).toMatchObject({value:2,unit:"h"});
  expect(m.schedule?.recurrence?.occurrenceDuration).toBe(2);
  if(text.includes("every")) expect(m.schedule?.recurrence).toMatchObject({period:8,periodUnit:"h"});
 }
});
it.each(["Infuse IV over 2 hours","Infuse 500 mL IV for 2 days","Mix 500 mL IV over 2 hours"])("never transfers an unowned elapsed interval to the medication: %s",text=>{
 for(const ms of members(text))for(const m of ms){expect(m.schedule?.recurrence?.occurrenceDuration).toBeUndefined();for(const a of m.amounts??[])expect(a.rateRatio).toBeUndefined();}
});
it.each([["Infuse 500 mL IV over 2 hours","764794000",500,500,2],["Give 20 mg in 500 mL IV over 4 hours","738990001",20,500,4],["ให้ยา 500 มิลลิลิตร ทางหลอดเลือดดำแบบหยด ใช้เวลาให้ยาครั้งละ 2 ชั่วโมง","764794000",500,500,2]] as const)("keeps the actual Method, not just a compatible rate, in both fresh labels: %s",(s,method,dose,volume,duration)=>{
 const p=parseSig(s);for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)])for(const label of [s,...["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))])for(const rows of members(label)){
  const a=rows.find(m=>m.amounts?.length)!;expect(a.method?.coding?.[0]?.code).toBe(method);expect(a.route?.coding?.[0]?.code).toBe("47625008");expect(a.amounts?.[0].quantity?.value).toBe(dose);
  expect(a.amounts?.[0].rateRatio?.numerator).toMatchObject({value:volume,unit:"mL"});expect(a.schedule?.recurrence?.occurrenceDuration).toBe(duration);
 }
});
it("keeps a homographic generic administration generic without its registered method-specific route",()=>{
 for(const rows of members("ให้ยา 500 มิลลิลิตร")){const a=rows[0];expect(a.method?.coding?.[0]?.code).not.toBe("764794000");expect(a.route).toBeUndefined();}
 for(const rows of members("Take 1 tablet ทางหลอดเลือดดำแบบหยด"))expect(rows.flatMap(m=>m.amounts??[])).toHaveLength(0);
});

it.each([
 ["Infuse at 100 mL/hr IV for 2 hours",100,"mL/h",2,"h","47625008",undefined],
 ["Infuse at 80 mL/min for 30 minutes",80,"mL/min",30,"min",undefined,undefined],
 ["Infuse IV at 0.5 L/h for 3 hours",0.5,"L/h",3,"h","47625008",undefined],
 ["Infuse 0.5 mg/kg/min IV for 20 minutes every 4 hours",0.5,"mg/kg/min",20,"min","47625008",4]
] as const)("never promotes an elapsed physical flow to a dose: %s",(s,value,unit,elapsed,elapsedUnit,route,period)=>{
 const prior=parseSig(s);for(const w of [prior.meta.canonical.course!,prior.fhir,prior.fhirNext,toFhirR5Dosages(prior.fhir,prior.course)]){
  for(const text of [s,...["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}))])for(const rows of members(text)){
   const m=rows.find(r=>r.amounts?.length)!;expect(m.method?.coding?.[0].code).toBe("764794000");expect(m.route?.coding?.[0].code).toBe(route);
   const a=m.amounts![0];expect(a.rate).toMatchObject({value,unit});expect(a.quantity).toBeUndefined();expect(a.rateRatio).toBeUndefined();
   expect(m.schedule?.recurrence).toMatchObject({occurrenceDuration:elapsed,occurrenceDurationUnit:elapsedUnit});expect(m.schedule?.recurrence?.period).toBe(period);
  }
 }
});
it.each(["Take 2 mg/h","Infuse 5 tablets/h","Infuse 2 doses/h","Infuse over 2 hours 1 tablet"])("does not treat a time/dose total or unsupported Method as infusion flow: %s",s=>{
 for(const rows of members(s))expect(rows.flatMap(m=>m.amounts??[]).some(a=>a.rate||a.rateRatio)).toBe(false);
});

it("renders the certified, entirely covered local rate once, without inventing a dose or duration",()=>{
 const source="Infuse 5 mg/h IV",p=parseSig(source),fresh=<T,>(v:T):T=>JSON.parse(JSON.stringify(v));
 for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])for(const locale of ["en","th"]){
  const word=formatSig(fresh(w),"long",{locale,realizationMode:"normalized"});
  expect(word.match(/5 mg\/h/g)).toHaveLength(1);
  for (const ms of members(word)){const a=ms.find(x=>x.amounts?.length)!;expect(a.amounts?.[0].rate).toMatchObject({value:5,unit:"mg/h"});
   expect(a.amounts?.[0].quantity).toBeUndefined();expect(a.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
   expect(a.route?.coding?.[0]?.code).toBe("47625008");expect(a.method?.coding?.[0]?.code).toBe("764794000");}
 }
});
it("uses edited detached R5 and R6 rates, keeping genuinely independent or unverified pump instructions",()=>{
 const p=parseSig("Infuse 5 mg/h IV"),r5=structuredClone(p.fhir),r6=structuredClone(p.fhirNext);
 r5[0].doseAndRate![0].rateQuantity!.value=9;
 r6.step![0].component![0].doseAndRate![0].rateQuantity!.value=9;
 for(const w of [r5,r6])for(const locale of ["en","th"]){
  const word=formatSig(w,"long",{locale,realizationMode:"normalized"});
  expect(word).toContain("9 mg/h");expect(word).not.toContain("5 mg/h");
 }
 const note="Use the blue pump only.";r5[0].text=note;r6.renderedInstruction=note;
 for(const w of [r5,r6])expect(formatSig(w,"long",{locale:"en",realizationMode:"normalized"})).toContain(note);
 const external=structuredClone(r5);delete external[0].extension;
 expect(formatSig(external,"long",{locale:"en",realizationMode:"normalized"})).toContain(note);
});

it.each([
 ["Infuse 500 mL IV over 1 to 2 hours",500,"mL",false],
 ["Infuse 20 mg IV for 1 to 2 hours",20,"mg",false],
 ["Infuse at 10 mL/h IV over 1 to 2 hours",10,"mL/h",true]
] as const)("keeps both runtime bounds on the actual amount or explicit rate without manufacturing the other: %s",(source,v,unit,isRate)=>{
 const p=parseSig(source),inputs=[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
 const check=(ms:ReturnType<typeof members>[number])=>{
  const [m]=ms.filter(x=>x.amounts?.length);
  expect(m.route?.coding?.[0]?.code).toBe("47625008");
  const [a]=m.amounts!;expect(isRate?a.rate:a.quantity).toMatchObject({value:v,unit});
  expect(isRate?a.quantity:a.rate).toBeUndefined();expect(a.rateRatio).toBeUndefined();
  const r=m.schedule?.recurrence;expect(r?.occurrenceDurationRange).toMatchObject({low:{value:1,unit:"h"},high:{value:2,unit:"h"}});
  if(r?.occurrenceDuration!==undefined)expect([r.occurrenceDuration,r.occurrenceDurationMax]).toEqual([1,2]);
 };
 for(const wire of inputs){check(importCanonicalCourse(wire).stages.flatMap(s=>s.administrations));
  for(const locale of ["en","th"])for(const ms of members(formatSig(wire,"long",{locale,realizationMode:"normalized"})))check(ms);}
});
it("retains the independently stated carrier, not a computed rate, for a ranged runtime",()=>{
 const source="Infuse 20 mg in 500 mL IV over 1 to 2 hours",p=parseSig(source),labels=new Set([source]);
 for(const wire of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])for(const locale of ["en","th"])
  labels.add(formatSig(wire,"long",{locale,realizationMode:"normalized"}));
 for(const label of labels)for(const ms of members(label)){
  const [m]=ms.filter(x=>x.amounts?.length);expect(m.amounts?.[0].quantity).toMatchObject({value:20,unit:"mg"});
  expect(m.carrierVolume).toMatchObject({value:500,unit:"mL"});expect(m.amounts?.[0].rateRatio).toBeUndefined();
  expect(m.schedule?.recurrence?.occurrenceDurationRange?.high?.value).toBe(2);
 }
 for(const s of ["Carrier volume: 500 mL","Infuse 20 mg in 500 mL over 1 to 2 hours; Carrier volume: 800 mL",
  "Take 20 mg in 500 mL","Mix 20 mg in 500 mL; Carrier volume: 800 mL"]){
  for(const ms of members(s))expect(ms.flatMap(m=>m.carrierVolume?.value??[])).toEqual([]);
 }
});

it("uses edited fluid and runtime endpoints on detached wires rather than stale original wording",()=>{
 const p=parseSig("Infuse 20 mg in 500 mL IV over 1 to 2 hours"),r5=structuredClone(p.fhir),r6=structuredClone(p.fhirNext);
 const first=Array.isArray(r5)?r5[0]:r5;
 for(const row of [first,r6.step![0].component![0]]){
  row.extension!.find(e=>e.valueQuantity?.unit==="mL")!.valueQuantity!.value=700;
  row.timing!.repeat!.extension!.find(e=>e.valueRange?.high?.unit==="h")!.valueRange!.high!.value=3;
 }
 for(const wire of [r5,r6])for(const locale of ["en","th"]){
  for(const ms of members(formatSig(wire,"long",{locale,realizationMode:"normalized"}))){
   const [m]=ms.filter(x=>x.amounts?.length);expect(m.amounts?.[0].quantity?.value).toBe(20);
   expect(m.carrierVolume?.value).toBe(700);expect(m.schedule?.recurrence?.occurrenceDurationRange?.high?.value).toBe(3);
   expect(m.amounts?.[0].rateRatio).toBeUndefined();
  }
 }
});

it.each([undefined,0,1])("reopens a neutral measured administration duration without inventing a fluid rate, route or schedule (lower endpoint %s)",lower=>{
 const range=lower!==undefined;
 const ur="urn:ezmedicationinput:StructureDefinition:timing-administration-duration",low={value:lower,unit:"h"},high={value:2,unit:"h"};
 const original={doseAndRate:[{doseQuantity:{value:1,unit:"mL"}}],timing:{repeat:{extension:[range?{url:ur,valueRange:{low,high}}:{url:ur,valueQuantity:high}]}}};
 const next=toDosageDetails([original]),options={orderedAt:"2027-01-01",from:"2027-01-01",timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
 for(const w of [[original],next,toFhirR5Dosages(next)])for(const l of ["en","th"] as const){
  const label=formatSig(w,"long",{locale:l,realizationMode:"normalized"}),p=parseSig(label,{locale:l});
  expect(p.meta.leftoverText).toBeFalsy();
  for(const c of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
   const data=JSON.parse(JSON.stringify(c)),all=importCanonicalCourse(data).stages.flatMap(s=>s.administrations);
   const doses=all.filter(x=>x.amounts?.length);expect(doses).toHaveLength(1);
   const d=doses[0],a=d.amounts![0],r=d.schedule?.recurrence;
   expect(a.quantity).toMatchObject({value:1,unit:"mL"});expect(a.rateRatio).toBeUndefined();expect(a.rateQuantity).toBeUndefined();
   expect(d.route).toBeUndefined();if(range)expect(r?.occurrenceDurationRange).toMatchObject({low,high});
   else{expect(r?.occurrenceDuration).toBe(2);expect(r?.occurrenceDurationUnit).toBe("h");expect(r?.occurrenceDurationMax).toBeUndefined();}
   expect(r?.courseLength).toBeUndefined();
   expect(nextDueDosesDetailed(data,options)).toEqual([]);expect(()=>calculateTotalUnits({...options,dosage:data})).toThrowError(expect.objectContaining({code:"timing-required"}));
  }
 }
});
it("does not make a neutral elapsed duration into a course or copy it to a second medicine",()=>{
 for(const rows of members("Use 1 mL over 2 hours. Take 2 tablets at noon.")){
  const fluid=rows.find(m=>m.amounts?.[0]?.quantity?.unit==="mL")!,tablet=rows.find(m=>m.amounts?.[0]?.quantity?.unit==="tab")!;
  expect(fluid.schedule?.recurrence?.occurrenceDuration).toBe(2);expect(fluid.amounts![0].rateRatio).toBeUndefined();
  expect(tablet.schedule?.recurrence?.occurrenceDuration).toBeUndefined();expect(tablet.amounts![0].quantity?.value).toBe(2);
 }
 for(const rows of members("Use 1 mL daily for 2 days")){
  const r=rows.find(m=>m.amounts?.length)!.schedule?.recurrence;expect(r?.courseLength?.value).toBe(2);expect(r?.courseLength?.code??r?.courseLength?.unit).toBe("d");expect(r?.occurrenceDuration).toBeUndefined();
 }
});

it.each(["Use 1 mL every 0 to 2 hours","Use 1 mL every 0 hours","Use 1 mL over -2 to 2 hours","Use 1 mL over 0 hours","Use 1 mL over 2 to 0 hours"])("rejects an invalid interval without losing the distinction between zero and positive bounds: %s",text=>{
 for(const rows of members(text))for(const term of rows){
  const r=term.schedule?.recurrence;
  expect(r?.occurrenceDurationRange).toBeUndefined();expect(r?.occurrenceDuration).toBeUndefined();
  expect(r?.period).toBeUndefined();expect(r?.frequency).toBeUndefined();
 }
});
