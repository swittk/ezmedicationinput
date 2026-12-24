import {it,expect} from "vitest";
import {AdviceArgumentRole as R,calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const opts={from:"2027-01-01T00:00:00Z",orderedAt:"2027-01-01T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:12};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
it.each([
 ["1 tab PO daily; take with plenty of water",2,true,false],
 ["1 tab PO daily; drink plenty of water",2,false,false],
 ["Take 1 tablet with plenty of water at noon",2,true,true],
 ["Take 1 tablet at noon with water",2,false,true],
 ["Take 1 tablet at noon with other medicines",2,false,true],
 ["Rinse with water at 08:00. Take 2 tablets at noon.",4,false,true],
 ["ล้างด้วยน้ำ เวลา 08:00:00; รับประทานครั้งละ 2 เม็ด ตอนเที่ยง.",4,false,true]
] as const)("keeps the true amount, governed/dietary advice and its actual clock on raw and separate own labels: %s",(text,count,withPlenty,noon)=>{
 const a=parseSig(text);expect(a.meta.leftoverText).toBeUndefined();
 for(const w of wires(a)){const labels=["en","th"].map(locale=>formatSig(w,"long",{locale,realizationMode:"normalized"}));
  for(const s of [text,...labels]){const r=parseSig(s);expect(r.meta.leftoverText).toBeUndefined();
   for(const x of wires(r)){expect(calculateTotalUnits({...opts,dosage:x}).totalUnits).toBe(count);
    const dates=nextDueDoses(x,opts).filter(t=>t.slice(0,10)<="2027-01-02");expect(dates).toHaveLength(2);if(noon)expect(dates.every(v=>v.slice(11,16)==="12:00")).toBe(true);}
   expect(r.fhir.some(row=>row.additionalInstruction?.some(i=>i.coding?.some(c=>c.code==="419303009")))).toBe(withPlenty);
   if(s===text&&/^1 tab/.test(s))expect(r.meta.canonical.course!.stages.flatMap(st=>st.administrations).find(m=>m.amounts?.length)?.method).toBeUndefined();
  }}
});
it("does not dispense an unsupported product or treat a caller-overridden Site as a material",()=>{
 for(const text of ["Drink other medicines at noon","Take Zorbix with water at noon"]){
   const a=parseSig(text);expect(a.fhir.flatMap(r=>r.doseAndRate??[])).toHaveLength(0);
   for(const w of wires(a))expect(()=>calculateTotalUnits({...opts,dosage:w})).toThrow();}
 const source="Take 1 tablet with clinic tea at noon",map={ "clinic tea":{code:"patient-tea",role:R.Substance,display:"clinic tea",dietaryMaterial:true as const} };
 const a=parseSig(source,{instructionConceptMap:map});expect(a.meta.leftoverText).toBeUndefined();expect(calculateTotalUnits({...opts,dosage:a.fhir}).totalUnits).toBe(2);
 const b=parseSig(source,{instructionConceptMap:{"clinic tea":{code:"clinic-site",role:R.Site}}});expect(b.meta.leftoverText).toBeTruthy();
 expect(parseSig("Take 1 tablet with food as needed for pain").fhir[0].timing?.repeat?.when).toEqual(["C"]);
});

it.each([
 ["Drink 500 mL water at noon",500,0],["Drink water 500 mL at noon",500,0],["Do not drink 500 mL water at noon",500,0],
 ["ดื่มน้ำ 250 มิลลิลิตร ตอนเที่ยง",250,0],["Mix 1 sachet then drink 500 mL water at noon",500,0],
 ["Drink 250 mL water each morning. Take 1 tablet at noon.",250,2]
] as const)("the directly measured substance belongs to its own instruction, not the medicine: %s",(source,volume,count)=>{
 const exercise=(w:ReturnType<typeof wires>[number])=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const drink=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).find(a=>a.predicate.lemma==="drink")!;
  expect(drink.polarity==="negate").toBe(source.startsWith("Do not"));
  expect(drink.args.find(a=>a.conceptId==="water"&&a.role===R.Substance)?.quantity).toMatchObject({value:volume,unit:"mL"});
  expect(drink.args.some(a=>a.role===R.Time)).toBe(true);
  expect(rows.flatMap(a=>a.amounts?.map(q=>[q.quantity.value,q.quantity.unit])??[])).toEqual(count?[[1,"tab"]]:[]);
  expect(calculateTotalUnits({...opts,dosage:w}).totalUnits).toBe(count);
  expect(nextDueDoses(w,{...opts,limit:2}).map(t=>t.slice(11,16))).toEqual(count?["12:00","12:00"]:[]);
 };
 const seen=new Set<string>();for(const w of wires(parseSig(source))){exercise(w);for(const locale of ["en","th"]){
  const text=formatSig(w,"long",{locale,realizationMode:"normalized"}),key=locale+"|"+text;if(seen.has(key))continue;seen.add(key);
  for(const reopened of wires(parseSig(text,{locale})))exercise(reopened);
 }}
});

// A meal/drink can have its own real clock without adding a medicinal visit.
// Use the independently authored tablet alone as the visit oracle, not a
// hardcoded default clock for an otherwise unscheduled daily administration.
it.each(["Take 1 tablet daily","Take 1 tablet at noon"].flatMap(tablet=>
 [tablet+"; Drink 200 mL water at 10:00.","Drink 200 mL water at 10:00; "+tablet+"."].map(source=>({tablet,source}))))
 ("retains the exact hydrated amount and local clock in either source order: $source",({tablet,source})=>{
 const expected=nextDueDoses(parseSig(tablet).fhir,{...opts,limit:2});expect(expected).toHaveLength(2);
 const check=(w:ReturnType<typeof wires>[number])=>{
  const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const drinks=rows.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(f=>f.predicate.lemma==="drink");
  expect(drinks).toHaveLength(1);
  expect(drinks[0].args.filter(a=>a.role===R.Substance&&a.conceptId==="water").map(a=>a.quantity)).toMatchObject([{value:200,unit:"mL"}]);
  expect(drinks[0].args.filter(a=>a.role===R.Time).map(a=>a.normalized)).toEqual(["10:00:00"]);
  expect(rows.flatMap(a=>a.amounts?.map(m=>[m.quantity.value,m.quantity.unit])??[])).toEqual([[1,"tab"]]);
  expect(nextDueDoses(w,{...opts,limit:2})).toEqual(expected);
  expect(calculateTotalUnits({...opts,dosage:w})).toMatchObject({totalUnits:2,unit:"tab"});
 };
 const seen=new Set<string>();for(const w of wires(parseSig(source))){check(w);
  for(const locale of ["en","th"]){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),key=locale+"|"+label;
   if(seen.has(key))continue;seen.add(key);for(const fresh of wires(parseSig(label,{locale})))check(fresh);}
 }
});
