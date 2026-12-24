import {expect,it} from "vitest";
import {AdviceArgumentRole} from "../../src/types";
import {calculateTotalUnits,formatSig,importCanonicalCourse,parseSig,toFhirR5Dosages} from "../../src";
const q={orderedAt:"2027-01-04",from:"2027-01-04",durationValue:2,durationUnit:"d" as const,timeZone:"UTC"};
function wires(s:string,locale?:string){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>structuredClone(x));}
function views(s:string){const raw=wires(s),labels=new Map<string,string>();for(const w of raw)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);
 return [...raw,...Array.from(labels,([s,l])=>wires(s,l)).flat()];}
it.each([["Take 1 tablet every 8 hours before surgery.","before","surgery",6],["Take 1 tablet after rehearsal every 8 hours.","after","rehearsal",6],
 ["Take 1 tablet during rehearsal at noon.","during","rehearsal",2]] as const)("keeps the authored activity on its own measured action, not an invented offset or treatment time: %s",(s,rel,text,n)=>{
 for(const w of views(s)){const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
  const med=rows.find(x=>x.amounts?.some(a=>a.quantity?.value===1))!;
  const f=med.syntax?.instructionGraph?.actions.find(f=>f.predicate.lemma==="take");expect(f?.args).toContainEqual(expect.objectContaining({role:"activity",text,relation:rel}));
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(n);}
});
it.each(["Wash hands with water at noon before rehearsal.","Wash hands before rehearsal with water at noon."])("keeps Site/Material/Time/Activity on affirmative nonmedication care in either modifier order: %s",s=>{
 for(const w of views(s)){const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),f=rows.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).find(x=>x.predicate.lemma==="wash")!;
  expect(f.args).toEqual(expect.arrayContaining([expect.objectContaining({role:"time",normalized:"NOON"}),expect.objectContaining({role:"substance",conceptId:"water",relation:"with"}),expect.objectContaining({role:"site"}),expect.objectContaining({role:"activity",relation:"before",text:"rehearsal"})]));expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(0);}
});
it("does not make a medication or schedule out of the Activity, transfer it past another Action, or borrow its sibling's positive dose",()=>{
 const s="Do not take 1 tablet before surgery. Take 2 tablets at noon.";
 for(const w of views(s)){const rows=importCanonicalCourse(w).stages.flatMap(x=>x.administrations),f=rows.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).find(x=>x.polarity==="negate")!;
  expect(f.args).toContainEqual(expect.objectContaining({role:"activity",relation:"before",text:"surgery"}));expect(rows.flatMap(r=>r.amounts?.map(x=>x.quantity?.value)??[])).toEqual([2]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(4);}
 for(const text of ["Take 1 tablet before breakfast.","Take 1 tablet after 6 hours.","1 tablet before surgery."]){
  const acts=importCanonicalCourse(wires(text)[0]).stages.flatMap(x=>x.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
  expect(acts.flatMap(a=>a.args).some(x=>x.role==="activity")).toBe(false);}
});
it("uses exactly the registered named Activity, not a cap under a longer clinical name or an uncoded substitute",()=>{
 const note="max 3-5 doses in 24 hours",short="care review",whole=short+" "+note;
 for(const text of [short,whole]){
  const instructionConceptMap={[text]:{code:"care-review",display:text,role:AdviceArgumentRole.Activity}};
  const parse=(s:string,locale?:string)=>{const p=parseSig(s,{locale,instructionConceptMap});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];};
  const initial=parse("Take 1 tablet before "+whole),labels=new Map<string,string>();
  for(const w of initial)for(const l of ["en","th"])labels.set(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l);
  for(const w of [...initial,...Array.from(labels,([s,l])=>parse(s,l)).flat()]){
   const med=importCanonicalCourse(structuredClone(w)).stages.flatMap(x=>x.administrations).find(a=>a.amounts?.[0].quantity?.value===1)!;
   const frame=med.syntax?.instructionGraph?.actions.find(f=>f.predicate.lemma==="take");
   expect(frame?.args).toContainEqual(expect.objectContaining({role:"activity",relation:"before",text,coding:expect.objectContaining({code:"care-review"})}));
   expect(med.limits?.map(l=>l.text)??[]).toEqual(text===short?[note]:[]);
  }
 }
});
it("a registered verbal Activity can modify a care or measured predicate without becoming a second administered action",()=>{
 for(const [s,owner,qty,total] of [
  ["After spraying, wash hands.","wash",undefined,0],["ก่อนพ่น ล้างมือ","wash",undefined,0],
  ["After spraying, apply 1 g to the wound daily.","apply",1,2],
  ["Spray 2 puffs twice daily. After spraying, rinse mouth with water.","rinse",2,8],
 ] as const){
  for(const w of views(s)){const all=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);
   const target=all.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma===owner)!;
   expect(target.args).toContainEqual(expect.objectContaining({role:"activity",normalized:"spray",relation:s.startsWith("ก่อน")?"before":"after"}));
   expect(all.flatMap(a=>a.amounts?.map(n=>n.quantity?.value)??[])).toEqual(qty===undefined?[]:[qty]);
   expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(total);
  }
 }
 for(const s of ["Before spraying.","After taking 2 tablets, wash hands."]){
  const p=parseSig(s);expect(importCanonicalCourse(p.fhir).stages.flatMap(g=>g.administrations).flatMap(r=>r.amounts??[])).toEqual([]);
 }
});
it("keeps an authored copular Activity local without absorbing a numeric or instruction complement",()=>{
 for(const [source,phrase] of [["Rinse mouth after visit is finished. Take 1 tablet at noon.","visit is finished"],["Take 1 tablet at noon. Rinse mouth after samples are processed.","samples are processed"]] as const)
  for(const d of views(source)){const rows=importCanonicalCourse(d).stages.flatMap(x=>x.administrations);
   const f=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma==="rinse_mouth");
   expect(f?.args).toContainEqual(expect.objectContaining({role:"activity",text:phrase,relation:"after"}));
   expect(rows.flatMap(a=>a.amounts?.map(n=>n.quantity?.value)??[])).toEqual([1]);expect(calculateTotalUnits({...q,dosage:d}).totalUnits).toBe(2);
  }
 for(const s of ["Rinse mouth after SBP is below 90.","Rinse mouth after whichever is take 2 tablets.","Take 1 tablet after visit is 08:00."]){
  const rows=importCanonicalCourse(wires(s)[0]).stages.flatMap(r=>r.administrations);
  expect(rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).flatMap(f=>f.args).filter(a=>a.role==="activity").some(a=>/below 90|2 tablets|08:00/.test(a.text))).toBe(false);
 }
});

it.each(["unique","same-display","explicit-key"] as const)("reopens one original Activity after terminology export; %s display",kind=>{
 const extra = kind==="same-display" ? {"different procedure":{role:AdviceArgumentRole.Site,display:"Clinic movement"}}
   :kind==="explicit-key"?{"Clinic movement":{role:AdviceArgumentRole.Site,code:"site-movement"}}:{};
 const instructionConceptMap={...extra,"clinic event":{code:"original-stretch",role:AdviceArgumentRole.Activity,
   display:"Clinic movement",i18n:{th:"กิจกรรมคลินิก"},aliases:["clinic stretch"]}};
 const sources=(s:string,locale:string)=>{
   const p=parseSig(s,{locale,instructionConceptMap});expect(p.meta.leftoverText??"").toBe("");
   return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));
 };
 const raw=sources("Take 1 tablet at noon before clinic stretch.","en");
 const labels=new Map<string,string>();
 for(const w of raw)for(const locale of ["en","th"])labels.set(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale);
 for(const [label,locale] of labels){
   if(locale==="en"&&kind!=="unique")expect(label).not.toContain("Clinic movement");
   if(locale==="th")expect(label).toContain("กิจกรรมคลินิก");
 }
 for(const w of [...raw,...Array.from(labels,([l,locale])=>sources(l,locale)).flat()]){
   const ads=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),a=ads.find(a=>a.amounts?.[0].quantity?.value===1)!;
   const args=a.syntax?.instructionGraph?.actions.flatMap(f=>f.args).filter(a=>a.role==="activity");
   expect(args).toMatchObject([{relation:"before",conceptId:"original-stretch",coding:{code:"original-stretch"}}]);
   expect(a.schedule?.recurrence?.activityTiming).toMatchObject([{relation:"before",activity:{coding:{code:"original-stretch"}}}]);
   expect(a.schedule?.recurrence?.anchors).toEqual(["NOON"]);
   expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2);
 }
});
