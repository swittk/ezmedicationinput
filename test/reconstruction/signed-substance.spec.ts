import {it,expect} from "vitest";
import {AdviceArgumentRole,parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,nextDueDoses,toFhirR5Dosages} from "../../src";
const start="2027-01-04T00:00:00Z",query={from:start,orderedAt:start,timeZone:"UTC",durationUnit:"d" as const,durationValue:7};
function wires(s:string,locale?:"en"|"th"){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>structuredClone(x));}
it.each([["No alcohol. Take 1 tablet at noon.",7,"alcohol"],["Take 2 tablets at noon. No alcoholic drinks.",14,"alcohol"],
 ["No water. Take 2 tablets at noon.",14,"water"],["No alc.",0,"alcohol"],["Avoid alcohol. Take 1 tablet at noon.",7,"alcohol"]])(
 "grounds a noun warning in a real substance without inheriting its neighbor's dose: %s",(s,n,id)=>{
 for(const raw of wires(s as string))for(const locale of ["en","th"] as const){
  const label=formatSig(raw,"long",{locale,realizationMode:"normalized"});if(locale==="th")expect(label).toMatch(/[ก-๛]/u);
  for(const w of [raw,...wires(label,locale)]){const a=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
   const frame=a.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.lemma==="avoid"||f.predicate.lemma==="drink"&&f.polarity==="negate");
   expect(frame,l(s,label)).toBeDefined();expect(frame?.args.some(x=>x.role==="substance"&&(x.conceptId===id||id==="alcohol"&&x.conceptId==="alcoholic-beverage")),l(s,label)).toBe(true);
   if(id==="alcohol")expect(a.flatMap(r=>r.additionalInstructions??[]).some(i=>i.coding?.some(c=>c.code==="419822006")),label).toBe(true);
   expect(calculateTotalUnits({...query,dosage:w}).totalUnits,label).toBe(n);
   if(n)expect(nextDueDoses(w,{...query,limit:2,eventClock:{NOON:"12:00"}}).map(v=>v.slice(0,16)),label).toEqual(["2027-01-04T12:00","2027-01-05T12:00"]);
  }
 }
});
function l(s:unknown,label:string){return s+" => "+label;}
it("does not invent an ingestion or withhold a medication when the nominal is unknown or overridden to a non-Substance",()=>{
 for(const s of ["No Zorbix.","No caffeine.","No 4 tablets.","Do not Zorbix."]){const p=parseSig(s);expect(p.meta.canonical.course!.stages.flatMap(st=>st.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(f=>f.predicate.lemma==="drink"&&f.polarity==="negate")).toBe(false);}
 for(const key of ["alc","alcohol"]){const p=parseSig("No "+key+".",{instructionConceptMap:{[key]:{code:"unrelated",role:AdviceArgumentRole.Object,display:"custom equipment"}}});expect(p.meta.canonical.course!.stages.flatMap(st=>st.administrations).some(a=>a.additionalInstructions?.some(i=>i.coding?.some(c=>c.code==="419822006")))).toBe(false);}
});

const hs={...query,eventClock:{HS:"22:00"},limit:2};
it.each([
 ["No alcohol or taking 1 tablet every 8 hours. Take 2 capsules at bedtime.","take","tab","Q8H",14],
 ["Take 2 capsules at bedtime. No alcohol or using 1 drop twice daily.","use","drop","BID",14],
 ["ห้ามดื่มแอลกอฮอล์หรือรับประทานครั้งละ 1 เม็ด วันละครั้ง","take","tab","QD",0],
 ["No water or taking 1 tablet daily on Monday. Take 2 capsules at bedtime.","take","tab","QD",14]
])("keeps the signed governor and the original dependent amount and cadence independent of a standing prescription: %s",(s,lemma,unit,code,expected)=>{
 for(const raw of wires(s as string)){
  const all=importCanonicalCourse(raw).stages.flatMap(st=>st.administrations);
  const edges=all.flatMap(a=>a.syntax?.instructionGraph?.connectorSpans??[]);
  expect(edges).toContainEqual(expect.objectContaining({coordination:"disjunction",actionEndpoints:{leftActionIndex:0,rightActionIndex:1}}));
  for(const locale of ["en","th"] as const){const text=formatSig(raw,"long",{locale,realizationMode:"normalized"});
   for(const w of [raw,...wires(text,locale)]){
    const rows=importCanonicalCourse(w).stages.flatMap(st=>st.administrations),frames=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
    expect(frames.some(f=>f.predicate.lemma==="drink"&&f.polarity==="negate"&&f.args.some(a=>a.role==="substance")),text).toBe(true);
    const f=frames.find(a=>a.predicate.lemma===lemma&&a.polarity==="negate");
    expect(f?.args.find(a=>a.role==="amount")?.quantity,text).toMatchObject({value:1,unit});
    expect(f?.args.find(a=>a.role==="time"&&a.coding?.code===code),text).toBeDefined();
    if((s as string).includes("Monday"))expect(f?.args.some(a=>a.normalized==="mon"),text).toBe(true);
    expect(calculateTotalUnits({...query,dosage:w}).totalUnits,text).toBe(expected);
    expect(nextDueDoses(w,hs).map(x=>x.slice(0,16)),text).toEqual(expected?["2027-01-04T22:00","2027-01-05T22:00"]:[]);
   }
  }
 }
});
it("requires a real governor for a noun-form action; a separate finite medication never inherits it",()=>{
 for(const s of ["taking 2 tablets at noon","using 2 drops at bedtime","taking 2 tablets daily in 2 divided doses"]){
  for(const w of wires(s))expect(nextDueDoses(w,hs)).toEqual([]);
 }
 for(const w of wires("No alcohol and take 2 tablets at noon.")){const a=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
  expect(a.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(f=>f.predicate.lemma==="take"&&f.polarity==="negate")).toHaveLength(0);
  expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(14);}
 const p=parseSig("No alcohol or taking 1 tablet daily",{instructionActionMap:{taking:{code:"sample",display:"Collect sample",procedural:true,definesDose:false}}});
 expect(p.meta.canonical.course!.stages.flatMap(s=>s.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]).some(f=>f.predicate.lemma==="take")).toBe(false);
});
