import {expect,it} from "vitest";
import {getInstructionActionLocaleAdapter,registerInstructionActionLocaleAdapter,EventTiming,parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,nextDueDosesDetailed,calculateTotalUnits,
 evaluateMedicationCondition,type MedicationCondition,FhirPeriodUnit} from "../../src";

type CanonicalDosageCourse=ReturnType<typeof importCanonicalCourse>;
const start="2027-01-04T00:00:00Z",query={from:start,orderedAt:start,timeZone:"UTC",limit:2,durationValue:2,durationUnit:FhirPeriodUnit.Day};
function wires(source:string,locale?:string){const x=parseSig(source,{locale});
 return [x.meta.canonical.course!,x.fhir,x.fhirNext,toFhirR5Dosages(x.fhir,x.course)].map(w=>importCanonicalCourse(JSON.parse(JSON.stringify(w))));}
function all(source:string,check:(course:CanonicalDosageCourse)=>void){for(const original of wires(source)){
 check(original);for(const locale of ["en","th"])for(const reopened of wires(formatSig(original,"long",{locale,realizationMode:"normalized"}),locale))check(reopened);
}}
const due=(c:CanonicalDosageCourse,sbp:number)=>nextDueDosesDetailed(c,{...query,evaluateCondition:(p:MedicationCondition)=>evaluateMedicationCondition(p,{sbp})});
it("preserves optionality and its own scalar threshold without making the dose obligatory",()=>{
 all("If SBP greater than or equal to 160 mmHg you may take 1 tablet at noon.",course=>{
  const rows=course.stages.flatMap(s=>s.administrations),r=rows.find(r=>r.amounts?.length)!;
  expect(r.predicate).toMatchObject({kind:"measurement",name:"sbp",operation:"ge",value:160,unit:"mmHg"});
  expect(r.asNeeded).toBe(true);expect(r.amounts![0].quantity?.value).toBe(1);
  expect(r.syntax?.instructionGraph?.actions.some(f=>f.predicate.lemma==="take"&&f.modality==="may")).toBe(true);
  expect(due(course,159)).toHaveLength(0);expect(due(course,160).map(v=>[v.time.slice(11,16),v.asNeeded])).toEqual([["12:00",true],["12:00",true]]);
 });
});
it.each([true,false])("retains an original quantity-free modal with local Time, without borrowing its independent prescription: %s",first=>{
 const a="If SBP greater than or equal to 160 mmHg you may take before dinner twice daily",b="Take 2 capsules at 08:00";
 all((first?a+". "+b:b+". "+a)+".",course=>{
  const rows=course.stages.flatMap(s=>s.administrations),rx=rows.find(r=>r.amounts?.length)!;
  expect(rx.asNeeded).not.toBe(true);expect(rx.predicate).toBeUndefined();
  const graph=rows.map(r=>r.syntax?.instructionGraph).find(g=>g?.actions.some(f=>f.modality==="may"))!;
  const edge=graph.relations?.find(e=>e.kind==="if"&&e.condition&&"measurement" in e.condition)!;
  expect(edge.condition).toMatchObject({measurement:{kind:"measurement",name:"sbp",operation:"ge",value:160,unit:"mmHg"}});
  expect(graph.actions[edge.toActionIndex!]).toMatchObject({modality:"may",predicate:{lemma:"take"},args:expect.arrayContaining([
   expect.objectContaining({role:"time",normalized:"CV",relation:"before"}),expect.objectContaining({role:"time",normalized:"BID"})])});
  for(const sbp of [100,200]){expect(due(course,sbp).map(v=>[v.time.slice(11,16),v.asNeeded])).toEqual([["08:00",false],["08:00",false]]);
   expect(calculateTotalUnits({...query,dosage:course,evaluateCondition:p=>evaluateMedicationCondition(p,{sbp})}).totalUnits).toBe(4);}
 });
});
it("does not fabricate a prescription from a modal without its own finite head or a missing condition",()=>{
 for(const source of ["May 3 tablets.","If blorz may take 3 tablets."]){
  expect(parseSig(source).meta.leftoverText).toBeTruthy();
  for(const c of wires(source))expect(c.stages.flatMap(s=>s.administrations).some(r=>r.amounts?.length)).toBe(false);
 }
});

it.each(["should","must"])("does not convert a prescribed %s into a permission, or an undosed instruction into a dose",mode=>{
 all("If SBP > 160 you "+mode+" take one tablet at noon.",course=>{
  const row=course.stages.flatMap(s=>s.administrations).find(r=>r.amounts?.length)!;
  expect(row.asNeeded).not.toBe(true);expect(row.syntax?.instructionGraph?.actions.some(f=>f.modality===mode)).toBe(true);
  expect(due(course,160)).toHaveLength(0);expect(due(course,170).map(v=>[v.time.slice(11,16),v.asNeeded])).toEqual([["12:00",false],["12:00",false]]);
 });
 all("If nausea, you "+mode+" take before dinner twice daily.",course=>{
  const rows=course.stages.flatMap(s=>s.administrations),g=rows[0].syntax?.instructionGraph;
  expect(rows.some(r=>r.amounts?.length||r.schedule||r.asNeeded)).toBe(false);
  expect(g?.actions.some(a=>a.modality===mode&&a.args.some(t=>t.relation==="before"&&t.normalized==="CV"))).toBe(true);
  expect(g?.relations?.some(e=>e.kind==="if"&&e.condition&&!("operator" in e.condition)&&e.condition.coding?.code==="422587007")).toBe(true);
 });
});

it.each([true,false])("does not turn permission to withhold its own 3 tablets into a mandatory hold on the 1-tablet regimen (%s)",front=>{
 const hold="If rash you may withhold 3 tablets at 20:00",rx="Take 1 tablet at 09:00 daily";
 all((front?hold+". "+rx:rx+". "+hold)+".",c=>{
  const rows=c.stages.flatMap(s=>s.administrations),active=rows.filter(r=>r.amounts?.length);
  expect(active).toHaveLength(1);expect(active[0].amounts![0].quantity?.value).toBe(1);expect(active[0].predicate).toBeUndefined();
  const g=rows.map(r=>r.syntax?.instructionGraph).find(g=>g?.actions.some(a=>a.modality==="may"))!;
  const condition=g.relations?.find(r=>r.kind==="if"&&r.condition&&!("operator" in r.condition)&&r.condition.coding?.code==="271807003");
  const f=g.actions[condition!.toActionIndex!];
  expect(f).toMatchObject({predicate:{lemma:"withhold-administration"},modality:"may",args:expect.arrayContaining([
   expect.objectContaining({role:"amount",quantity:expect.objectContaining({value:3})}),expect.objectContaining({role:"time",normalized:"20:00:00"})])});
  for(const rash of [false,true]){expect(nextDueDosesDetailed(c,{...query,evaluateCondition:()=>rash}).map(v=>[v.time.slice(11,16),v.asNeeded])).toEqual([["09:00",false],["09:00",false]]);
    expect(calculateTotalUnits({...query,dosage:c,evaluateCondition:()=>rash}).totalUnits).toBe(2);}
 });
});
it("keeps actual mandatory Withhold of the selected dose distinct",()=>{
 all("Take 1 tablet at 09:00 daily. If rash withhold the dose.",c=>{
  const predicate=c.stages[0].administrations[0].predicate!;
  expect(predicate).toMatchObject({kind:"not",condition:{kind:"state",finding:{code:"271807003"}}});
  const leaf=predicate.kind==="not"&&predicate.condition.kind==="state"?predicate.condition:undefined;
  for(const rash of [false,true]){const visits=nextDueDosesDetailed(c,{...query,evaluateCondition:p=>evaluateMedicationCondition(p,{[leaf!.name]:rash})});
   expect(visits.map(v=>v.time.slice(11,16))).toEqual(rash?[]:["09:00","09:00"]);}
 });
});

it("uses the current event-wording provider for the original local nominal, not a closed list of languages",()=>{
 const original=getInstructionActionLocaleAdapter("en"),event=EventTiming["Before Dinner"];
 try{
  registerInstructionActionLocaleAdapter({...original,eventPositionTerms:{...original.eventPositionTerms,[event]:"before the evening meal"}});
  const p=parseSig("If nausea, you may take before dinner twice daily.");
  for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)]){
   const a=importCanonicalCourse(JSON.parse(JSON.stringify(w))).stages[0].administrations[0];
   const t=a.syntax?.instructionGraph?.actions[0].args.find(arg=>arg.relation==="before");
   expect(t?.normalized).toBe("CV");expect(t?.i18n?.en).toBe("before the evening meal");expect(a.schedule).toBeUndefined();
  }
 }finally{registerInstructionActionLocaleAdapter(original);}
});

it.each([
 ["If dizzy you may take it with food","take","may","theme","it","404640003"],
 ["If dizzy you may take the medication with food","take","may","theme","product","404640003"],
 ["If dizzy you may rinse with water","rinse","may","substance","11713004","404640003"],
 ["If rash you can wash the blue bowl","wash","can","object","blue bowl","271807003"]
])("retains the original object's valence on the qualified head: %s", (direction,lemma,mode,role,value,code)=>{
 for(const source of ["Take 1 tablet at 09:00 daily. "+direction+".",direction+". Take 1 tablet at 09:00 daily."]){
  all(source,c=>{
   const rows=c.stages.flatMap(s=>s.administrations),actual=rows.filter(r=>r.amounts?.length);
   expect(actual).toHaveLength(1);expect(actual[0].amounts![0].quantity?.value).toBe(1);
   expect(actual[0].predicate).toBeUndefined();expect(actual[0].asNeeded).not.toBe(true);
   const graph=rows.map(r=>r.syntax?.instructionGraph).find(g=>g?.relations?.some(e=>e.kind==="if"));
   const edge=graph?.relations?.find(r=>r.kind==="if"&&r.condition&&!("operator" in r.condition)&&r.condition.coding?.code===code);
   const f=edge?.toActionIndex!==undefined&&graph?.actions[edge.toActionIndex];
   expect(f).toMatchObject({predicate:{lemma},modality:mode});
   if(!f)throw new Error("missing original modal target");
   expect(f.args.some(a=>a.role===role&&(a.coding?.code===value||a.normalized===value||a.text===value||value==="it"&&a.text==="ยานี้"||role==="object"&&direction.endsWith("the "+value)&&a.text==="the "+value))).toBe(true);
   if(value==="it")expect(f.args.find(a=>a.role==="theme")).toMatchObject({coding:{code:"product"},i18n:{th:"ยานี้"}});
   if(lemma==="take")expect(f.args.some(a=>a.role==="time"&&a.relation==="with"&&a.normalized==="C")).toBe(true);
   for(const condition of [true,false]){
    expect(nextDueDosesDetailed(c,{...query,evaluateCondition:()=>condition}).map(x=>[x.time.slice(11,16),x.asNeeded])).toEqual([["09:00",false],["09:00",false]]);
    expect(calculateTotalUnits({...query,dosage:c,evaluateCondition:()=>condition}).totalUnits).toBe(2);
   }
  });
 }
});

it("keeps the exact shorter original Thai Action before an adjoining complete medication referent",async()=>{
 const {lexInput}=await import("../../src/lexer/lex");
 for(const head of ["รับประทาน","กิน"]){
  const noun="ยานี้",source=head+noun+"พร้อมอาหาร",tokens=lexInput(source,{locale:"th"});
  expect(tokens[0]).toMatchObject({original:head,canonical:"take",sourceStart:0,sourceEnd:head.length});
  const end=head.length+noun.length;
  expect(tokens.filter(t=>t.sourceStart>=head.length&&t.sourceEnd<=end).map(t=>t.original).join("")).toBe(noun);
  // No completed referent follows: the original longer Action alias stays intact.
  expect(lexInput(head+"ยาทุกวัน",{locale:"th"})[0]).toMatchObject({original:head+"ยา",canonical:"take"});
 }
});
