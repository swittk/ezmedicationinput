import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages} from "../../src/index";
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
 expect(words.ports.map(p=>p.id).sort()).toEqual(["dimensional.in","dimensional.runtime-governor","dimensional.rate-label","dimensional.rate-per"].sort());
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
