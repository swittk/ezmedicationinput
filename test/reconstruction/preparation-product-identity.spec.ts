import {expect,it} from "vitest";
import {AdviceArgumentRole,AdviceForce,getMedicationInstructionAction,parseSig,importCanonicalCourse,formatSig,toFhirR5Dosages,calculateTotalUnits,nextDueDoses,type ParseOptions} from "../../src";
const env={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const};
const clinic={instructionConceptMap:{dopamine:{code:"clinic-dopamine",role:AdviceArgumentRole.Theme,display:"dopamine",i18n:{th:"โดพามีน"},localeAliases:{th:["โดพามีน"]}}}} satisfies ParseOptions;
function carriers(text:string,options:ParseOptions={}){const p=parseSig(text,options);return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>structuredClone(x));}
function checks(text:string,options:ParseOptions,inspect:(w:ReturnType<typeof carriers>[number])=>void){
 const seen=new Set<string>();for(const w of carriers(text,options)){
  inspect(w);for(const locale of ["en","th"]){const s=formatSig(w,"long",{locale,realizationMode:"normalized"}),key=locale+"|"+s;
   if(!seen.has(key)){seen.add(key);for(const cold of carriers(s,{...options,locale}))inspect(cold);}
  }
 }
}
it.each([["Mix 1 sachet then give dopamine at noon",clinic],["Mix 1 sachet then give Zorbix at noon",{}],["Give Zorbix at noon then mix 1 sachet",{}],["ผสม 1 ซอง แล้วให้ยา dopamine ตอนเที่ยง",{}]] as const)("never borrows the preparation as a dose of the independently named medication: %s",(s,o)=>{
 checks(s,o,w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  expect(rows.flatMap(r=>r.amounts??[])).toHaveLength(0);
  const acts=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
  expect(acts.some(a=>a.predicate.lemma==="mix"&&a.args.some(q=>q.quantity?.value===1&&q.quantity.unit==="sachet"))).toBe(true);
  expect(acts.some(a=>["give","administer"].includes(a.predicate.lemma)&&a.args.some(q=>/dopamine|โดพามีน|zorbix/i.test(q.text)))).toBe(true);
  expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
  expect(formatSig(w,"long",{locale:"en",realizationMode:"normalized"})).toMatch(/dopamine|โดพามีน|zorbix/i);
 });
});
it.each(["Mix 1 sachet then drink at noon","Mix 1 sachet then drink it at noon","Mix 1 sachet then drink the medication at noon","ผสม 1 ซอง แล้วดื่มยานี้ ตอนเที่ยง"])("keeps a genuine open, pronominal, or generic product reference: %s",s=>{
 checks(s,{},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  expect(rows.flatMap(r=>r.amounts?.map(a=>[a.quantity.value,a.quantity.unit])??[])).toEqual([[1,"sachet"]]);
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(2);
 });
});
it("preserves a true caller-defined medicine's own Amount and identity",()=>{
 checks("Give dopamine 2 mg at noon",clinic,w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  expect(rows.flatMap(r=>r.amounts?.map(a=>[a.quantity.value,a.quantity.unit])??[])).toEqual([[2,"mg"]]);
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(4);
  expect(rows.some(r=>r.syntax?.instructionGraph?.actions.some(f=>f.args.some(a=>a.conceptId==="clinic-dopamine")))).toBe(true);
 });
});

it.each(["Mix 1 sachet then give dopamine 2 mg at noon","Give dopamine 2 mg at noon then mix 1 sachet"])("separates two genuine quantities in either order: %s",s=>{
 checks(s,{},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  expect(rows.flatMap(r=>r.amounts?.map(a=>[a.quantity.value,a.quantity.unit])??[])).toEqual([[2,"mg"]]);
  expect(rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).some(a=>a.predicate.lemma==="mix"&&a.args.some(q=>q.quantity?.value===1&&q.quantity.unit==="sachet"))).toBe(true);
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(4);
 });
});

it.each(["Drink it each morning and evening.","ดื่มยานี้ ตอนเช้า และ ตอนเย็น."])("a bare product pronoun is not an independently stated medication: %s",s=>{
 checks(s,{},w=>{
  expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).flatMap(a=>a.amounts??[])).toEqual([]);
  expect(nextDueDoses(w,{...env,limit:2})).toEqual([]);
  expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
 });
});
it.each([["Mix 1 sachet then give your dopamine at noon",clinic],["Mix 1 sachet then give another Zorbix at noon",{}]] as const)("a separately referenced product cannot consume the earlier quantity: %s",(s,o)=>{
 checks(s,o,w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),a=rows.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).find(v=>v.predicate.lemma==="give"||v.predicate.lemma==="administer")!;
  const named=a.args.find(v=>v.role==="theme");expect(named?.text).toMatch(/dopamine|โดพามีน|Zorbix/i);
  expect(named?.text).toMatch(/your|ของคุณ|another|อีกตัว/i);
  if(o===clinic)expect(named?.conceptId).toBe("clinic-dopamine");else expect(named?.coding).toBeUndefined();
  expect(rows.flatMap(r=>r.amounts??[])).toHaveLength(0);expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
 });
});

it.each([["chew the Zorbix then mix 1 sachet","chew"],["Mix 1 sachet then chew the Zorbix","chew"],
 ["Mix 1 sachet then take the Zorbix","take"]] as const)("a determined literal object closes its actual owner's product valence: %s",(s,verb)=>{
 checks(s+". Take 2 tablets at noon.",{},w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),acts=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
  expect(rows.flatMap(r=>r.amounts?.map(a=>[a.quantity.value,a.quantity.unit])??[])).toEqual([[2,"tab"]]);
  expect(acts.some(a=>a.predicate.lemma==="mix"&&a.args.some(q=>q.quantity?.value===1&&q.quantity.unit==="sachet"))).toBe(true);
  expect(acts.some(a=>a.predicate.lemma===verb&&a.args.some(q=>/^zorbix$/i.test(q.text)&&!q.coding))).toBe(true);
  expect(nextDueDoses(w,{...env,limit:2}).map(x=>x.slice(11,16))).toEqual(["12:00","12:00"]);
  // The undosed, independently named medicine still lacks a complete
  // dosing-time/amount. Do not return a total for the whole course.
  expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
 });
});
it.each(["Mix 1 sachet then chew at noon","Mix 1 sachet then chew it at noon","Mix 1 sachet then chew the medication at noon"])("a genuinely open or anaphoric object still accepts the actual prepared quantity: %s",s=>{
 checks(s,{},w=>{const rows=importCanonicalCourse(w).stages.flatMap(t=>t.administrations);
  expect(rows.flatMap(r=>r.amounts?.map(a=>[a.quantity.value,a.quantity.unit])??[])).toEqual([[1,"sachet"]]);expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(2);
 });
});

// A configured medication predicate may accept BOTH a concrete Object and a
// body Site. Matching Method and Site is not enough when its object already
// names a different medicine. Conversely the genuinely bare predicate can
// still refer to the preceding treatment at that exact selected Site.
it("requires an actually unoccupied referent when a located signed Method matches a previous prescription",()=>{
 const th="ป้ายทดสอบ",definition={...getMedicationInstructionAction("chew")!,code:"topical-chew",display:"Testapply",
  aliases:["testapply",th],i18n:{en:"testapply",th},localeAliases:{th:[th]},defaultForce:AdviceForce.Instruction,
  applicationVerb:true,activityAliases:[],verbRouteHint:undefined,administrationMethod:{system:"urn:test",code:"testapply",display:"Testapply"}};
 const options:ParseOptions={instructionActionMap:{testapply:definition,[th]:definition}};
 for(const object of ["","the Zorbix "])for(const boundary of [". ","; "])checks(
   "Testapply 2 g in the left eye at noon"+boundary+"Do not testapply "+object+"in the left eye if dizzy.",options,w=>{
    const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),rx=rows.find(r=>r.amounts?.[0]?.quantity?.value===2)!;
    expect(rx).toBeDefined();const guards=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(f=>f.predicate.lemma==="topical-chew"&&f.polarity==="negate");
    expect(guards.length).toBeGreaterThan(0);
    if(object){
     expect(rx.predicate).toBeUndefined();expect(guards.some(f=>f.args.some(a=>a.text.toLowerCase()==="zorbix"))).toBe(true);
     expect(nextDueDoses(w,{...env,limit:2,evaluateCondition:()=>false}).map(t=>t.slice(11,16))).toEqual(["12:00","12:00"]);
    }else expect(rx.predicate).toMatchObject({kind:"not",condition:{kind:"state",finding:{code:"404640003"}}});
   });
});

// A configured genuine dual-use predicate may name a patient action OR act
// on equipment. Only its selected direct operand resolves those rights.
it("does not feed a prepared product into a local operating instruction on the same eligible head",()=>{
 const label="testdose",th="ทำ",definition={...getMedicationInstructionAction("drink")!,code:label,display:label,
  aliases:[label,th],i18n:{en:label,th},localeAliases:{th:[th]},activityAliases:[],procedural:true,primaryAdministrationHead:true,
  argumentParserConfig:{directObjectCategory:"operation" as const,directObjectRole:AdviceArgumentRole.Object}};
 const opts:ParseOptions={instructionActionMap:{[label]:definition,[th]:definition}};
 for(const setting of [""," at 125 mL/h"])checks("Mix 1 sachet then testdose a test"+setting+". Take 2 tablets at noon.",opts,w=>{
   const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
   expect(rows.flatMap(r=>r.amounts??[]).map(a=>[a.quantity?.value,a.quantity?.unit,a.rate])).toEqual([[2,"tab",undefined]]);
   const acts=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
   expect(acts.some(a=>a.predicate.lemma==="mix"&&a.args.some(x=>x.quantity?.unit==="sachet"))).toBe(true);
   const op=acts.find(a=>a.predicate.lemma===label);expect(op?.args.some(x=>x.role==="object"&&x.conceptId==="diagnostic-test")).toBe(true);
   if(setting)expect(op?.args.some(x=>x.role==="manner"&&x.text.includes("125"))).toBe(true);
   expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(4);
 });
 const raw=importCanonicalCourse(parseSig("Mix 1 sachet then testdose at noon",opts).fhirNext);
 expect(raw.stages.flatMap(s=>s.administrations).flatMap(r=>r.amounts??[]).map(a=>[a.quantity?.value,a.quantity?.unit])).toEqual([[1,"sachet"]]);
});

// An abbreviated ocular Site and "once daily" are real rival readings.
// The unit *selected on the source portion*, not the recipient's empty
// quantity slot or a later diluent, retains its ordinary eligibility.
it.each([
 ["Mix 1 tablet then give OD at noon","tab",false,{}],
 ["Mix 1 zunit then give OD at noon","tab",false,{unitMap:{zunit:"tab"}}],
 ["Mix 1 drop then instill OD at noon","drop",true,{}],
 ["Mix 1 zunit then instill OD at noon","drop",true,{unitMap:{zunit:"drop"}}],
 ["Measure 1 tablet then mix with water and give OD at noon","tab",false,{}],
] as const)("checks the transferred unit against its own recipient’s ocular abbreviation: %s",(text,unit,eye,options)=>{
 checks(text,options,w=>{
  const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  const rx=rows.filter(r=>r.amounts?.length);expect(rx).toHaveLength(1);
  expect(rx[0].amounts!.map(a=>[a.quantity.value,a.quantity.unit])).toEqual([[1,unit]]);
  if(eye){
   expect(rx[0].target?.coding?.some(c=>c.code==="1290032005")).toBe(true);
   expect(rx[0].route?.coding?.some(c=>c.code==="54485002")).toBe(true);
  }else{
   expect(rx[0].target).toBeUndefined();expect(rx[0].route).toBeUndefined();
   expect(rx[0].schedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d"});
  }
  expect(nextDueDoses(w,{...env,limit:2}).map(t=>t.slice(11,16))).toEqual(["12:00","12:00"]);
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(2);
 });
});
it("does not pass ocular eligibility across a separately measured medication",()=>{
 checks("Mix 1 tablet then give OD at noon. Take 2 tablets at 08:00.",{},w=>{
  const rx=importCanonicalCourse(w).stages.flatMap(x=>x.administrations).filter(r=>r.amounts?.length);
  expect(rx.map(r=>[r.amounts![0].quantity.value,r.route?.coding?.[0]?.code,r.target?.coding?.[0]?.code])).toEqual([[1,undefined,undefined],[2,"26643006",undefined]]);
  expect(nextDueDoses(w,{...env,limit:4}).map(t=>t.slice(11,16))).toEqual(["08:00","12:00","08:00","12:00"]);
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(6);
 });
});
