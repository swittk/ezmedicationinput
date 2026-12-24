import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../src";
const from="2027-01-04T00:00:00Z",q={from,orderedAt:from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const};
function wires(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});expect(p.meta.leftoverText).toBeFalsy();return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(d=>JSON.parse(JSON.stringify(d)));}
const cases=[
 {s:"Mix 1 sachet twice daily in 30 mL water then drink",wanted:[1,"sachet"],n:14,local:"BID",vehicle:30},
 {s:"ผสมยา 1 ซอง วันละ 2 ครั้ง ในน้ำ 30 มิลลิลิตร แล้วดื่ม",wanted:[1,"sachet"],n:14,local:"BID",vehicle:30},
 {s:"Mix 2 packets every 8 hours in 120 mL water and drink",wanted:[2,"packet"],n:42,local:"recurrence-interval",vehicle:120},
 {s:"Mix 1 sachet BID in 30 mL water then drink 15 mL once daily",wanted:[15,"mL"],n:105,local:"BID",vehicle:30},
 {s:"Mix 1 sachet twice daily then give dopamine 2 mg at noon",wanted:[2,"mg"],n:14,local:"BID"},
 {s:"Mix 1 sachet twice daily then drink every 8 hours",wanted:[1,"sachet"],n:21,local:"BID"},
 {s:"Mix 1 sachet twice daily in 30 mL water",wanted:undefined,n:0,local:"BID",vehicle:30},
 {s:"At noon mix 1 sachet then drink",wanted:[1,"sachet"],n:"timing-required",local:"NOON"}
] as const;
it.each(cases)("keeps the preparing occurrence and actual patient's dose and time on separate owners: $s",c=>{
 const check=(d:ReturnType<typeof wires>[number])=>{
  const members=importCanonicalCourse(d).stages.flatMap(s=>s.administrations),actions=members.flatMap(m=>m.syntax?.instructionGraph?.actions??[]);
  const mix=actions.find(a=>a.predicate.lemma==="mix");expect(mix).toBeDefined();
  expect(mix!.args).toContainEqual(expect.objectContaining({role:"time",normalized:c.local}));
  expect(mix!.args.some(x=>x.role==="theme"&&x.quantity?.value)).toBe(true);
  if("vehicle" in c)expect(mix!.args).toContainEqual(expect.objectContaining({role:"substance",conceptId:"water",quantity:expect.objectContaining({value:c.vehicle,unit:"mL"})}));
  const qty=members.flatMap(m=>m.amounts??[]).map(x=>[x.quantity?.value,x.quantity?.unit]);
  expect(qty).toEqual(c.wanted?[c.wanted]:[]);
  if(typeof c.n==="number")expect(calculateTotalUnits({...q,dosage:d}).totalUnits).toBe(c.n);
  else expect(()=>calculateTotalUnits({...q,dosage:d})).toThrow(expect.objectContaining({code:c.n}));
 };
 for(const d of wires(c.s)){check(d);for(const l of ["en","th"] as const){
  const label=formatSig(d,"long",{locale:l,realizationMode:"normalized"});
  for(const reread of wires(label,l))check(reread);
 }}
});
it.each(["Mix 1 sachet up to 3 times per day in water then drink","Mix 1 sachet up to 20 mL per day in water then drink"])("preserves the full preparation ceiling without creating a patient visit: %s",s=>{
 const count=s.indexOf("3 times")>=0;
 for(const d of wires(s))for(const locale of ["en","th"] as const){
  const text=formatSig(d,"long",{locale,realizationMode:"normalized"});
  for(const w of wires(text,locale)){
   const row=importCanonicalCourse(w).stages[0].administrations[0];
   expect(row.amounts?.[0]?.quantity).toMatchObject({value:1,unit:"sachet"});
   expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
   const time=row.syntax?.instructionGraph?.actions.find(a=>a.predicate.lemma==="mix")?.args.find(a=>a.role==="time");
   if(count)expect(time?.occurrenceCap).toMatchObject({max:3,period:1,periodUnit:"d"});
   else expect(time?.text).toMatch(/20 mL per day/i);
   expect(()=>calculateTotalUnits({...q,dosage:w})).toThrow(expect.objectContaining({code:"timing-required"}));
  }
 }
});
