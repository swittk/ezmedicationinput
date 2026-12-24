import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits} from "../../src";
import {requireLexicalWork} from "../../src/composition/bounded";
import {indicationGrammar} from "../../src/composition/grammar/indication";
const epoch="2027-01-04T00:00:00Z";
function views(text:string){
 const raw=parseSig(text),c=raw.meta.canonical.course!;
 const parsed=[raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(c,"long",{locale,realizationMode:"normalized"}),{locale}))];
 return parsed.flatMap(p=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(source=>JSON.parse(JSON.stringify(source))));
}
it("retains the actual reason and onset on its own measured Action before or after a Time, including both generated labels",()=>{
 for(const [text,code,phase,period] of [
   ["Take 1 tablet PRN headache every 6 hours.","25064002",undefined,6],
   ["Take 1 tablet every 6 hours as needed for headache.","25064002",undefined,6],
   ["Take 1 tablet at onset of migraine.","37796009","onset",undefined],
   ["Take 1 tablet as needed.",undefined,undefined,undefined]
 ] as const)for(const wire of views(text)){
   const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations);const owned=rows.find(r=>r.amounts?.some(a=>a.quantity.value===1))!;
   expect(owned?.asNeeded).toBe(true);expect(owned.syntax?.prn?.reasons?.[0]?.coding?.code).toBe(code);
   expect(owned.syntax?.prn?.reasons?.[0]?.triggerPhase).toBe(phase);expect(owned.schedule?.recurrence?.period).toBe(period);
 }
});
it("does not turn an unlicensed nominal or an IF guard into a new PRN order",()=>{
 for(const text of ["Take 1 tablet for headache.","If dizzy, take 1 tablet at noon."])
   for(const r of parseSig(text).meta.canonical.course!.stages.flatMap(s=>s.administrations))expect(r.asNeeded).not.toBe(true);
});
it("transports the same original negative Dose, Time and Need without executing them on a real neighboring order",()=>{
 for(const adjunct of ["Do not take 3 tablets at 08:00","Do not take 3 tablets as needed"])
 for(const text of [adjunct+". Take 1 tablet at noon.","Take 1 tablet at noon. "+adjunct+"."])for(const dosage of views(text)){
   const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
   const amounts=rows.flatMap(r=>r.amounts?.map(q=>q.quantity.value)??[]);expect(amounts).toEqual([1]);
   expect(rows.find(r=>r.amounts?.length)?.asNeeded).not.toBe(true);
   const neg=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.polarity==="negate");
   expect(neg?.args.some(a=>a.quantity?.value===3)).toBe(true);
   if(adjunct.indexOf("08:00")>=0)expect(neg?.args.some(a=>a.role==="time"&&a.normalized?.slice(0,5)==="08:00")).toBe(true);
   else expect(neg?.args.some(a=>a.role==="manner"&&(a.asNeeded||a.text))).toBe(true);
   expect(calculateTotalUnits({dosage,from:epoch,orderedAt:epoch,timeZone:"UTC",eventClock:{NOON:"12:00"},durationValue:7,durationUnit:"d"}).totalUnits).toBe(7);
 }
});
it("uses sealed original lexical lookup and shared open-valence equations",()=>{
 expect(()=>requireLexicalWork(indicationGrammar)).not.toThrow();
});

it("a positive verbal suffix may govern a symptom; fronted WHEN, explicit IF and an inhibitory warning keep their actual scope",()=>{
 for(const text of ["ผสม1 ซอง จากนั้นดื่มเมื่อปวด.","Mix 1 sachet then drink as needed for pain.","Mix 1 sachet then as needed for pain drink."])
  for(const w of views(text)){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),d=rows.find(x=>x.amounts?.length)!;
   expect(d.amounts![0].quantity.value).toBe(1);expect(d.asNeeded).toBe(true);expect(d.predicate).toBeUndefined();
   expect(d.syntax?.prn?.reason?.coding?.code).toBe("22253000");
   expect(d.syntax?.instructionGraph?.actions.map(a=>a.predicate.lemma)).toEqual(["mix","drink"]);
  }
 for(const text of ["เมื่อเวียนศีรษะ กิน 1 เม็ดตอนเที่ยง","ถ้าเวียนศีรษะ กิน 1 เม็ดตอนเที่ยง"])
  for(const w of views(text)){
   const d=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(x=>x.amounts?.length)!;
   expect(d?.predicate?.kind).toBe("state");expect(d.asNeeded).not.toBe(true);
  }
 // Unmarked WHEN on a selected medication can also describe a condition;
 // do not require one reading of ambiguous wording or lose the actual pain.
 for(const w of views("กิน 1 เม็ดเมื่อปวด")){
   const r=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(a=>a.amounts?.length)!;
   expect(r.amounts?.[0]?.quantity.value).toBe(1);
   expect(r.asNeeded?r.syntax?.prn?.reason?.coding?.code:JSON.stringify(r.predicate)).toContain("22253000");
 }
 for(const w of views("ห้ามกิน 3 เม็ดเมื่อเวียนศีรษะ. กิน 1 เม็ดตอนเที่ยง")){
   const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   const g=rows.map(r=>r.syntax?.instructionGraph).find(v=>v?.relations?.some(k=>k.kind==="if"))!;
   expect(g.actions[g.relations!.find(e=>e.kind==="if")!.toActionIndex!].polarity).toBe("negate");
   expect(rows.find(r=>r.amounts?.length)?.asNeeded).not.toBe(true);
 }
});

it("carries the original jointly required or alternative findings and per-reason onset across all wires and both regenerated labels",()=>{
 for(const [text,expected] of [
  ["Take 1 tablet every 6 hours at migraine onset or as needed for headache.",[["37796009","onset"],["25064002",undefined]]],
  ["Take 1 tablet when headache starts or pain.",[["25064002","onset"],["22253000","onset"]]],
  ["Take 1 tablet PRN nausea or PRN fever.",[["422587007",undefined],["386661006",undefined]]],
  ["Take 1 tablet PRN nausea and fever or headache.",[[["422587007","386661006"],undefined],["25064002",undefined]]]
 ] as const)for(const w of views(text)){
   const d=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(x=>x.amounts?.length)!;
   expect(d.amounts![0].quantity.value).toBe(1);expect(d.asNeeded).toBe(true);
   expect(d.syntax?.prn?.reasons?.map(r=>[r.conjunction?.operands.map(a=>"role" in a?a.coding?.code:undefined)??r.coding?.code,r.triggerPhase])).toEqual(expected);
 }
 for(const s of ["Take 1 tablet nausea or fever.","Take 1 tablet at migraine starts.","Take 1 tablet when headache onset."])
   for(const r of parseSig(s).meta.canonical.course!.stages.flatMap(k=>k.administrations))expect(r.asNeeded).not.toBe(true);
});
it("does not distribute a signed symptom list onto a different positive dose in either source order",()=>{
 const warning="Do not take 3 tablets as needed for nausea or fever";
 for(const s of [warning+". Take 1 tablet at noon.","Take 1 tablet at noon. "+warning+"."])for(const w of views(s)){
  const rows=importCanonicalCourse(w).stages.flatMap(k=>k.administrations);
  expect(rows.filter(r=>r.asNeeded)).toHaveLength(0);expect(rows.flatMap(r=>r.amounts?.map(q=>q.quantity.value)??[])).toEqual([1]);
  const neg=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).find(a=>a.polarity==="negate");
  expect(neg?.args.some(a=>a.role==="manner"&&a.text.indexOf("fever")!==-1)).toBe(true);
  expect(calculateTotalUnits({dosage:w,from:epoch,orderedAt:epoch,timeZone:"UTC",eventClock:{NOON:"12:00"},durationValue:7,durationUnit:"d"}).totalUnits).toBe(7);
 }
});

it("keeps a postverbal present symptom optional on the original quantified and timed medication across all detached labels",()=>{
 for(const [text,n,hours,code] of [
  ["รับประทานยา 1 เม็ด ทุก 6 ชั่วโมง เมื่อมีอาการปวด",1,6,"22253000"],
  ["สูดยา 2 พัฟ ทุก 4 ชั่วโมงเมื่อหอบ",2,4,"267036007"],
  ["รับประทานยา 1 เม็ด ทุก 6 ชั่วโมง เมื่อมีอาการปวด. กิน 2 แคปซูลตอนเที่ยง",1,6,"22253000"]
 ] as const){
   const raw=parseSig(text),sources=(p:typeof raw)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>JSON.parse(JSON.stringify(w)));
   for(const original of sources(raw)){
     const course=importCanonicalCourse(original);
     const wires=[original,...(["th","en"] as const).flatMap(locale=>sources(parseSig(formatSig(course,"long",{locale,realizationMode:"normalized"}),{locale})))];
     for(const wire of wires){
       const rows=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations).filter(r=>r.amounts?.length);
       const prn=rows.find(r=>r.asNeeded)!;
       expect(prn?.amounts?.[0]?.quantity.value).toBe(n);
       expect(prn.syntax?.prn?.reason?.coding?.code).toBe(code);expect(prn.predicate).toBeUndefined();
       expect(prn.schedule?.recurrence?.period).toBe(hours);expect(prn.schedule?.recurrence?.periodUnit).toBe("h");
       if(text.includes("แคปซูล")){const independent=rows.find(r=>!r.asNeeded)!;expect(independent?.amounts?.[0]?.quantity.value).toBe(2);expect(independent.predicate).toBeUndefined();}
     }
   }
 }
 for(const t of ["รับประทาน 1 เม็ด เมื่อเกิดอาการปวด","ถ้ามีอาการปวด กิน 1 เม็ดตอนเที่ยง"]){
   for(const wire of views(t)){
    const r=importCanonicalCourse(wire).stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
    expect(r.asNeeded).not.toBe(true);expect(r.predicate?.kind).toBe("state");
   }
 }
});
