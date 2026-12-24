import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,calculateTotalUnits,evaluateMedicationCondition,importCanonicalCourse} from "../../src";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
const epoch="2027-01-04T00:00:00Z";
it.each([
 ["If dizzy take 1 tablet at noon; otherwise take 2 tablets at bedtime.",2,4],
 ["Unless dizzy take 1 tablet at noon, otherwise take 2 tablets at bedtime.",4,2],
 ["Take 1 tablet at noon if dizzy. Else take 2 tablets at bedtime.",2,4],
 ["If dizzy do not take 3 tablets, otherwise take 2 tablets at bedtime.",0,4],
 ["ถ้าเวียนศีรษะ กิน 1 เม็ด ตอนเที่ยง มิฉะนั้น กิน 2 เม็ด ก่อนนอน",2,4]
] as const)("binds only the original alternative to the opposite actual condition: %s",(source,yes,no)=>{
 const result=parseSig(source);
 const check=(parsed:typeof result)=>{for(const dosage of wires(parsed))for(const [present,total] of [[true,yes],[false,no]] as const){
  const r=calculateTotalUnits({dosage,from:epoch,orderedAt:epoch,timeZone:"UTC",durationValue:2,durationUnit:"d",evaluateCondition:q=>evaluateMedicationCondition(q,{dizzy:present,dizziness:present,"เวียนศีรษะ":present})});
  expect(r.totalUnits).toBe(total);
 }};
 check(result);
 for(const w of wires(result))for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});check(parseSig(label,{locale}));}
});
it.each(["Otherwise take 3 tablets at noon.","Take 1 tablet at noon. Otherwise take 3 tablets at bedtime.","If florn take 1 tablet; otherwise take 3 tablets.","If dizzy take 1 tablet at noon. Wash hands. Otherwise take 3 tablets."])("does not invent an antecedent or an unconditional alternative: %s",s=>{
 const p=parseSig(s);expect(p.fhir.some(d=>d.doseAndRate?.some(r=>r.doseQuantity?.value===3))).toBe(false);
});

it.each([
 ["Take 1 tablet twice daily only if systolic BP > 160 AND heart rate at least 60; otherwise hold and contact clinic.",true,false],
 ["Take 1 tablet twice daily only if systolic BP > 160 OR heart rate at least 60; otherwise hold and contact clinic.",false,false],
 ["รับประทาน 1 เม็ด วันละ 2 ครั้ง เฉพาะเมื่อความดันมากกว่า 160 และชีพจรอย่างน้อย 60 มิฉะนั้นงดยาและติดต่อคลินิก",true,false],
 ["รับประทาน 1 เม็ด วันละ 2 ครั้ง เฉพาะเมื่อความดันมากกว่า 160 หรือชีพจรอย่างน้อย 60 ไม่เช่นนั้นหยุดยาแล้วติดต่อคลินิก",false,true],
] as const)("retains the true numeric beneficiary and its nondispensing opposite across every fresh carrier: %s",(s,and,then)=>{
 const check=(p:ReturnType<typeof parseSig>)=>{
  expect(p.meta.leftoverText).toBeUndefined();
  for(const dosage of wires(p).map(w=>structuredClone(w))){
   const rows=importCanonicalCourse(dosage).stages.flatMap(st=>st.administrations);
   const rx=rows.filter(r=>r.amounts?.length);expect(rx).toHaveLength(1);
   expect(rx[0].amounts![0].quantity).toMatchObject({value:1,unit:"tab"});expect(rx[0].schedule?.recurrence?.frequency).toBe(2);
   expect(rx[0].predicate?.kind).toBe(and?"all":"any");
   for(const bp of [150,170])for(const hr of [55,65]){
    const facts={sbp:bp,"systolic bp":bp,"ความดัน":bp,"pulse":hr,"heart rate":hr,"ชีพจร":hr};
    const active=and?bp>160&&hr>=60:bp>160||hr>=60;
    expect(evaluateMedicationCondition(rx[0].predicate!,facts)).toBe(active);
    const report=calculateTotalUnits({dosage,from:epoch,orderedAt:epoch,timeZone:"UTC",durationValue:2,durationUnit:"d",evaluateCondition:q=>evaluateMedicationCondition(q,facts)});
    expect(report.totalUnits).toBe(active?4:0);
   }
   const graphs=rows.flatMap(r=>r.syntax?.instructionGraph?[r.syntax.instructionGraph]:[]);
   const guarded=graphs.flatMap(g=>g.relations?.filter(e=>e.alternativeCue).map(e=>({edge:e,action:g.actions[e.toActionIndex!]}))??[]);
   expect(guarded).toHaveLength(2);
   for(const {edge} of guarded)expect(edge).toMatchObject({kind:"unless",condition:{operator:and?"all":"any",operands:[
    {measurement:{operation:"gt",value:160}},{measurement:{operation:"ge",value:60}}]}});
   expect(guarded[1].action.predicate.lemma).toBe("contact");
   if(guarded[0].action.predicate.lemma==="administer")expect(guarded[0].action.polarity).toBe("negate");
   else expect(then?["stop"]:["hold","withhold-administration"]).toContain(guarded[0].action.predicate.lemma);
   expect(graphs.some(g=>g.relations?.some(e=>e.kind==="then" && g.actions[e.toActionIndex!]?.predicate.lemma==="contact"))).toBe(then);
  }
 };
 const p=parseSig(s);check(p);
 for(const wire of wires(p))for(const locale of ["en","th"] as const)check(parseSig(formatSig(structuredClone(wire),"long",{locale,realizationMode:"normalized"}),{locale}));
});
it("never treats an unrelated held object or a preceding care instruction as a medication antecedent",()=>{
 for(const text of ["Otherwise hold the bottle.","If dizzy wash the face; otherwise hold.","If dizzy wash the face; otherwise hold your breath."]){
  const p=parseSig(text);for(const w of wires(p)){
   const rows=importCanonicalCourse(w).stages.flatMap(st=>st.administrations);
   expect(rows.some(r=>r.amounts?.length)).toBe(false);
   expect(rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).some(a=>a.predicate.lemma==="withhold-administration"||a.predicate.lemma==="administer")).toBe(false);
  }
 }
});

it.each([
 ["Take 1 tablet at 08:00 daily for 2 days otherwise, call clinic.","call"],
 ["รับประทาน 1 เม็ด เวลา 08:00 น. วันละ 1 ครั้ง นาน 2 วัน มิฉะนั้น, พบแพทย์","consult"],
] as const)("keeps an unbound alternative on the original advice, never on the prescribed dose: %s",(s,lemma)=>{
 const check=(p:ReturnType<typeof parseSig>)=>{
  expect(p.meta.leftoverText).toBeUndefined();
  for(const dosage of wires(p).map(w=>structuredClone(w))){
   const rows=importCanonicalCourse(dosage).stages.flatMap(st=>st.administrations),drugs=rows.filter(r=>r.amounts?.length);
   expect(drugs).toHaveLength(1);expect(drugs[0].amounts![0].quantity).toMatchObject({value:1,unit:"tab"});
   expect(drugs[0].predicate).toBeUndefined();expect(drugs[0].asNeeded).not.toBe(true);
   for(const value of [false,true])expect(calculateTotalUnits({dosage,from:epoch,orderedAt:epoch,timeZone:"UTC",durationValue:3,durationUnit:"d",evaluateCondition:()=>value}).totalUnits).toBe(2);
   const scopes=rows.flatMap(r=>{
    const g=r.syntax?.instructionGraph;return g?.relations?.filter(e=>e.alternativeCue).map(e=>[g.actions[e.toActionIndex!]?.predicate.lemma,e.condition])??[];});
   expect(scopes).toEqual([[lemma,undefined]]);
  }
 };
 const p=parseSig(s);check(p);
 for(const w of wires(p))for(const locale of ["en","th"] as const)check(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale}));
});
