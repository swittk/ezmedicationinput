import {tokenize} from "../../src/parser";
import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
const week={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
it.each(["Choose one: Take 1 tablet (at 08:00 and at 20:00) on Monday or Take 2 tablets (at 09:00 and at 18:00) on Friday.",
 "Choose one: Take 1 tablet at 08:00, 20:00 on Monday or Take 2 tablets at 09:00, 18:00 on Friday.",
 "เลือกอย่างใดอย่างหนึ่ง: รับประทานครั้งละ 1 เม็ด เวลา 08:00, 20:00 ในวันจันทร์ หรือ รับประทานครั้งละ 2 เม็ด เวลา 09:00, 18:00 ในวันศุกร์"])("keeps each complete alternative and its own conjunction: %s",source=>{
 const p=parseSig(source);
 function verify(wire:Parameters<typeof importCanonicalCourse>[0],label:string){
   const items=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);
   expect(items.map(m=>m.amounts?.[0]?.quantity?.value),label).toEqual([1,2]);
   expect(items.map(m=>[m.schedule?.recurrence?.dayOfWeek,m.schedule?.recurrence?.clocks]),label).toEqual([
    [["mon"],["08:00:00","20:00:00"]],[["fri"],["09:00:00","18:00:00"]]]);
   expect(items[0].choice?.groupId,label).toBeTruthy();
   expect(items[0].choice?.groupId,label).toBe(items[1].choice?.groupId);
   expect(items[0].choice?.branchId,label).not.toBe(items[1].choice?.branchId);
   for(const m of items){const c=m.choice!;expect(calculateTotalUnits({...week,dosage:wire,alternativeChoices:{[c.groupId]:c.branchId}}).totalUnits,label).toBe(2*m.amounts![0].quantity.value!);}
 }
 for(const wire of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
   verify(wire,source);
   for(const locale of ["en","th"] as const){const label=formatSig(wire,"long",{locale,realizationMode:"normalized"});
     verify(parseSig(label,{locale}).fhirNext,label);}
 }
});
it("keeps the exact original physical enclosure through lexical normalization, never a nearby unbalanced one",()=>{
 for(const [locale,text] of [["en","(Take 1 tablet (at 08:00 and at 20:00) on Monday)."],
  ["th","(รับประทานครั้งละ 1 เม็ด (เวลา 08:00 และ เวลา 20:00) ในวันจันทร์)."]] as const){
  const tokens=tokenize(text,{locale}),open=tokens.filter(t=>t.parenthesis);
  expect(open).toHaveLength(2);
  for(const first of open){
   const box=first.parenthesis!,last=tokens.find(t=>t.closingParenthesis===box);
   expect(last?.sourceEnd).toBe(box.end);expect(first.sourceStart).toBe(box.start);
   expect(text.slice(box.start-1,box.start)).toBe("(");expect(text.slice(box.end,box.end+1)).toBe(")");
  }
  const unmatched=text.substring(0,text.length-2)+".",tape=tokenize(unmatched,{locale});
  expect(tape.filter(t=>t.parenthesis)).toHaveLength(1);
  expect(tape[0].parenthesis).toBeUndefined();
 }
});
