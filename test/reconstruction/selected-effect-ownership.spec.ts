import {expect,it} from "vitest";
import {parseSig,formatSig,projectCanonicalCourse,importCanonicalCourse,toFhirR5Dosages,nextDueDosesDetailed,calculateTotalUnits,FhirPeriodUnit} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:2,durationValue:2,durationUnit:FhirPeriodUnit.Day};
function wires(text:string,locale?:string){const p=parseSig(text,{locale});expect(p.meta.leftoverText).toBeFalsy();
 return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(x=>importCanonicalCourse(JSON.parse(JSON.stringify(x))));}
type Course=ReturnType<typeof importCanonicalCourse>;
function verify(text:string,check:(c:Course,coldLocale?:string)=>void){for(const c of wires(text)){
 check(c);for(const locale of ["en","th"])for(const cold of wires(formatSig(c,"long",{locale,realizationMode:"normalized"}),locale))check(cold,locale);
}}
it.each([
 ["May cause drowsiness","may",false,"79519003",true],
 ["May not cause drowsiness","may",true,"79519003",false],
 ["Might not cause drowsiness","might",true,"79519003",false],
 ["Cannot cause drowsiness","can",true,"79519003",false],
 ["May cause a rash","may",false,"271807003",false],
 ["Causes nausea",undefined,false,"422587007",false],
] as const)("preserves the original reported finding and sign without changing an independent dose (%s)",(warning,mode,negative,code,hasCode)=>{
 const rx="Take 2 tablets at noon";
 for(const text of [warning+". "+rx+".",rx+". "+warning+"."])verify(text,(c,coldLocale)=>{
  const rows=c.stages.flatMap(s=>s.administrations),rxs=rows.filter(r=>r.amounts?.length),g=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
  expect(rxs).toHaveLength(1);expect(rxs[0].amounts![0].quantity?.value).toBe(2);expect(rxs[0].predicate).toBeUndefined();expect(rxs[0].asNeeded).not.toBe(true);
  const f=g.filter(a=>a.predicate.semanticClass==="effect");expect(f).toHaveLength(1);expect(f[0].force).toBe("warning");
  if(coldLocale==="th" && negative && (mode==="may" || mode==="might"))expect(["may","might"]).toContain(f[0].modality);
  else expect(f[0].modality).toBe(mode);
  expect(f[0].polarity==="negate").toBe(negative);
  expect(f[0].args).toContainEqual(expect.objectContaining({role:"object",coding:expect.objectContaining({code})}));
  const annotated=projectCanonicalCourse(c).fhir.flatMap(d=>d.additionalInstruction??[]).flatMap(n=>n.coding??[]);
  expect(annotated.some(v=>v.code==="418639000")).toBe(hasCode);
  expect(nextDueDosesDetailed(c,q).map(v=>[v.time.slice(11,16),v.asNeeded])).toEqual([["12:00",false],["12:00",false]]);
  expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(4);
 });
});
it("does not manufacture an effect or authorize a drug from unrelated wording",()=>{
 for(const s of ["May cause 5 tablets.","Do not may cause drowsiness.","May cause q6h."]){
  const p=parseSig(s);expect(p.meta.leftoverText).toBeTruthy();expect(p.meta.canonical.course!.stages.flatMap(t=>t.administrations).some(m=>m.amounts?.length)).toBe(false);
 }
 const custom=parseSig("May cause drowsiness.",{symptomMap:{drowsiness:{coding:{system:"urn:clinic:finding",code:"local-d"},text:"drowsiness"}}});
 expect(custom.fhir.flatMap(d=>d.additionalInstruction??[]).flatMap(n=>n.coding??[]).some(c=>c.code==="418639000")).toBe(false);
 const rows=custom.meta.canonical.course!.stages.flatMap(s=>s.administrations),object=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[])[0].args[0];
 expect(object.coding).toMatchObject({system:"urn:clinic:finding",code:"local-d"});expect(object.conceptId).not.toBe("drowsiness");
});

it("a contextual condition can govern an original warning, but cannot diagnose its patient or qualify a neighboring dose",()=>{
 for(const warning of ["If affected, do not drive.","Do not drive if affected.","ห้ามขับรถหากมีอาการ."]){
  const event="May cause drowsiness.",rx="Take 2 tablets at noon.";
  for(const text of [event+" "+warning+" "+rx,rx+" "+event+" "+warning])verify(text,c=>{
   const rows=c.stages.flatMap(s=>s.administrations),med=rows.filter(r=>r.amounts?.length);
   expect(med).toHaveLength(1);expect(med[0].amounts![0].quantity.value).toBe(2);expect(med[0].predicate).toBeUndefined();expect(med[0].asNeeded).not.toBe(true);
   const graphs=rows.flatMap(m=>m.syntax?.instructionGraph?[m.syntax.instructionGraph]:[]);
   const frames=graphs.flatMap(g=>g.actions);expect(frames.find(f=>f.predicate.lemma==="cause")).toMatchObject({modality:"may"});
   expect(frames.find(f=>f.predicate.lemma==="drive")).toMatchObject({polarity:"negate"});
   const scoped=graphs.flatMap(g=>g.relations?.filter(r=>r.kind==="if").map(e=>[g.actions[e.toActionIndex!]?.predicate.lemma,e.condition])??[]);
   expect(scoped).toEqual([["drive",expect.objectContaining({role:"condition",conceptId:"contextually-affected"})]]);
   expect(nextDueDosesDetailed(c,q).map(v=>v.time.slice(11,16))).toEqual(["12:00","12:00"]);
   expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(4);
  });
 }
 for(const text of ["If affected, take 2 tablets at noon.","If affected, do not drive. Otherwise take 1 tablet at noon.","If blorz, take 1 tablet at noon."]){
  const p=parseSig(text),c=p.meta.canonical.course!;expect(nextDueDosesDetailed(c,q)).toEqual([]);
  expect(c.stages.flatMap(s=>s.administrations).some(d=>d.predicate?.kind==="state"&&d.predicate.finding?.code==="79519003")).toBe(false);
 }
});

it("retains each genuinely negated finite action, its own object and its shared warning condition without touching a separately administered drug",()=>{
 const en="May cause drowsiness; If affected, do not drive or operate machinery; avoid alcohol.";
 const th="อาจทำให้ง่วงซึม; ห้ามขับขี่ยานพาหนะหรือทำงานกับเครื่องจักรหากมีอาการ; หลีกเลี่ยงเครื่องดื่มแอลกอฮอล์.";
 for(const [warning,med] of [[en,"Take 2 tablets at noon."],[th,"รับประทาน 2 เม็ด ตอนเที่ยง."]]){
  for(const s of [warning+" "+med,med+" "+warning])verify(s,c=>{
   const rows=c.stages.flatMap(s=>s.administrations),rx=rows.filter(r=>r.amounts?.length);
   expect(rx).toHaveLength(1);expect(rx[0].amounts![0].quantity.value).toBe(2);expect(rx[0].predicate).toBeUndefined();
   const graphs=rows.flatMap(m=>m.syntax?.instructionGraph?[m.syntax.instructionGraph]:[]),f=graphs.flatMap(g=>g.actions);
   expect(f.filter(a=>a.predicate.lemma==="cause")).toHaveLength(1);
   expect(f.find(a=>a.predicate.lemma==="cause")).toMatchObject({modality:"may",args:expect.arrayContaining([expect.objectContaining({conceptId:"drowsiness"})])});
   expect(f.filter(a=>a.polarity==="negate").map(a=>a.predicate.lemma)).toEqual(["drive","operate"]);
   expect(f.find(a=>a.predicate.lemma==="operate")?.args).toContainEqual(expect.objectContaining({role:"object",conceptId:"machinery"}));
   expect(f.find(a=>a.predicate.lemma==="avoid")?.args.some(a=>a.role==="substance")).toBe(true);
   const scoped=graphs.flatMap(g=>g.relations?.filter(e=>e.kind==="if").map(e=>[g.actions[e.toActionIndex!]?.predicate.lemma,e.condition?.conceptId])??[]);
   expect(scoped).toEqual([["drive","contextually-affected"],["operate","contextually-affected"]]);
   expect(nextDueDosesDetailed(c,q).map(v=>v.time.slice(11,16))).toEqual(["12:00","12:00"]);
   expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(4);
  });
 }
 for(const s of ["Do not drive or take 3 tablets.","If blorz, take 3 tablets at noon."]){
  const p=parseSig(s);expect(nextDueDosesDetailed(p.meta.canonical.course!,q)).toEqual([]);
 }
});

it("preserves an original activity adjunct on a signed nondosing verb without turning it into the medicine’s event anchor",()=>{
 for(const [advice,lemma,relation] of [["Do not drive after taking.","drive","after"],["Do not lie down before taking.","lie-down","before"]] as const){
  const med="Take 1 tablet once.";
  for(const s of [med+" "+advice,advice+" "+med])verify(s,c=>{
   const rows=c.stages.flatMap(t=>t.administrations),drug=rows.filter(r=>r.amounts?.length);
   expect(drug).toHaveLength(1);expect(drug[0].amounts![0].quantity.value).toBe(1);
   const frames=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]),n=frames.filter(f=>f.predicate.lemma===lemma);
   expect(n).toHaveLength(1);expect(n[0].polarity).toBe("negate");
   expect(n[0].args.filter(a=>a.role==="activity")).toEqual([expect.objectContaining({role:"activity",relation})]);
   expect(nextDueDosesDetailed(c,q).map(v=>v.time.slice(0,19))).toEqual(["2027-01-04T00:00:00"]);
   expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(1);
  });
 }
 // In the opposing reading the prescribed medicine, not the warning,
 // really owns the event, so its time cannot default to the order instant.
 const m=parseSig("Take 1 tablet once after dialysis.").meta.canonical.course!;
 expect(nextDueDosesDetailed(m,q)).toEqual([]);
});

it("one direct object stays on its affirmative or prohibited Action through a further Activity, never on a neighboring prescription",()=>{
 for(const [operand,lemma,object,relation,negative] of [
   ["Do not operate machinery after taking.","operate","machinery","after",true],
   ["Operate machinery before rinsing.","operate","machinery","before",false],
   ["Do not chew the zorbix after taking.","chew","zorbix","after",true],
   ["Do not open a zorbix after taking.","open","zorbix","after",true]
 ] as const)for(const s of [operand+" Take 1 tablet once.","Take 1 tablet once. "+operand])verify(s,c=>{
   const rows=c.stages.flatMap(t=>t.administrations),med=rows.filter(r=>r.amounts?.length),actions=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]);
   expect(med).toHaveLength(1);expect(med[0].amounts![0].quantity.value).toBe(1);expect(med[0].schedule?.recurrence?.activityTiming).toBeUndefined();
   const fs=actions.filter(f=>f.predicate.lemma===lemma);expect(fs).toHaveLength(1);
   expect(fs[0].polarity==="negate").toBe(negative);expect(fs[0].args.filter(a=>a.role==="activity")).toEqual([expect.objectContaining({relation})]);
   const originalNames=[object,...(operand.indexOf("the "+object)>=0?["the "+object]:operand.indexOf("a "+object)>=0?["a "+object]:[])];
   expect(fs[0].args.filter(a=>(a.role==="object"||a.role==="theme")&&(a.conceptId===object||originalNames.indexOf(a.text)>=0))).toHaveLength(1);
   expect(nextDueDosesDetailed(c,q).map(v=>v.time.slice(0,19))).toEqual(["2027-01-04T00:00:00"]);
   expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(1);
 });
});

it("an original avoidance object licenses local warning Time or Activity, never a drug administrator or a specific medication hold",()=>{
 for(const [modifier,role,relation] of [["after rinsing","activity","after"],["before bed","time","before"],["before dinner","time","before"],["at 08:00","time",undefined]] as const){
  const advice="Avoid alcohol "+modifier+".",rx="Take 1 tablet at noon.";
  for(const source of [advice+" "+rx,rx+" "+advice])verify(source,c=>{
   const rows=c.stages.flatMap(s=>s.administrations),med=rows.filter(r=>r.amounts?.length),warn=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(a=>a.predicate.lemma==="avoid");
   expect(med).toHaveLength(1);expect(med[0].amounts![0].quantity.value).toBe(1);expect(med[0].predicate).toBeUndefined();
   expect(warn).toHaveLength(1);expect(warn[0].force).toBe("warning");expect(warn[0].polarity).not.toBe("negate");
   expect(warn[0].args).toContainEqual(expect.objectContaining({role:"substance",conceptId:"alcohol"}));
   const local=warn[0].args.filter(a=>a.role===role);expect(local).toHaveLength(1);expect(local[0].relation).toBe(relation);
   expect(nextDueDosesDetailed(c,q).map(v=>v.time.slice(11,16))).toEqual(["12:00","12:00"]);expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(2);
  });
 }
 // A number cannot stand in for the original licensed harmful substance.
 const unresolved=parseSig("Avoid 5 mL at noon.").meta.canonical.course!;
 expect(nextDueDosesDetailed(unresolved,q)).toEqual([]);
});

it("a fronted event stays on the selected signed or affirmative warning, not on the next prescription",()=>{
 for(const [prefix,lemma,relation,negative] of [
   ["After dialysis, do not drive.","drive","after",true],["Before taking, do not operate machinery.","operate","before",true],
   ["After rinsing, do not take 3 tablets.","take","after",true],["After dialysis, avoid alcohol.","avoid","after",false]
 ] as const)for(const source of [prefix+" Take 1 tablet at noon.","Take 1 tablet at noon. "+prefix])verify(source,c=>{
   const rows=c.stages.flatMap(s=>s.administrations),drug=rows.filter(r=>r.amounts?.length),fs=rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).filter(f=>f.predicate.lemma===lemma);
   expect(drug).toHaveLength(1);expect(drug[0].amounts![0].quantity.value).toBe(1);expect(drug[0].schedule?.recurrence?.activityTiming).toBeUndefined();
   expect(fs).toHaveLength(1);expect(fs[0].polarity==="negate").toBe(negative);
   const activities=fs[0].args.filter(a=>a.role==="activity");expect(activities).toHaveLength(1);expect(activities[0].relation).toBe(relation);
   if(lemma==="take")expect(fs[0].args).toContainEqual(expect.objectContaining({quantity:expect.objectContaining({value:3})}));
   expect(nextDueDosesDetailed(c,q).map(v=>v.time.slice(11,16))).toEqual(["12:00","12:00"]);expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(2);
 });
 // A fronted event on an actual measured one-time administration requires
 // the event. Being first does not license an implicit order-time visit.
 for(const source of ["Before dialysis take 3 tablets once. Take 1 tablet at noon.",
   "Take 1 tablet at noon. Before dialysis, take 3 tablets once."])verify(source,c=>{
   const rows=c.stages.flatMap(s=>s.administrations),rx=rows.find(r=>r.amounts?.[0].quantity.value===3)!;
   expect(rx.schedule?.recurrence?.activityTiming?.[0].relation).toBe("before");
   expect(nextDueDosesDetailed(c,q).map(v=>v.time.slice(11,16))).toEqual(["12:00","12:00"]);
 });
});

it("keeps a timed warning on the original finite activity without scheduling or withholding a different medicine",()=>{
 const med="Take 1 tablet at noon.",clock="08:00:00";
 const clauses=[
  ["Do not drive at 08:00.",clock,false],["At 08:00 do not drive.",clock,false],
  ["Do not drive on Monday.","mon",false],["On Monday do not drive.","mon",false],
  ["Do not drive at 8 am after taking.",clock,true],["After taking do not drive at 08:00.",clock,true],
  ["ห้ามขับรถ เวลา 08:00.",clock,false]
 ] as const;
 for(const [clause,time,after] of clauses)for(const text of [med+" "+clause,clause+" "+med])verify(text,c=>{
  const rows=c.stages.flatMap(x=>x.administrations),rx=rows.filter(x=>x.amounts?.length);
  expect(rx).toHaveLength(1);expect(rx[0].amounts![0].quantity.value).toBe(1);expect(rx[0].predicate).toBeUndefined();
  const f=rows.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).filter(a=>a.predicate.lemma==="drive");
  expect(f).toHaveLength(1);expect(f[0].polarity).toBe("negate");
  expect(f[0].args.filter(a=>a.role==="time").map(a=>a.normalized)).toEqual([time]);
  if(after)expect(f[0].args).toContainEqual(expect.objectContaining({role:"activity",relation:"after"}));
  expect(nextDueDosesDetailed(c,q).map(v=>v.time.slice(11,16))).toEqual(["12:00","12:00"]);
  expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(2);
 });
 const alone=parseSig("At 08:00 do not drive.").meta.canonical.course!;
 expect(nextDueDosesDetailed(alone,q)).toEqual([]);
 expect(alone.stages.flatMap(x=>x.administrations).some(x=>x.amounts?.length)).toBe(false);
});

it("preserves a signed product's original measured form qualifier, amount and cadence independently of its neighboring prescription",()=>{
 const med="Take 2 tablets at noon.";
 for(const [direction,unit,value,route] of [
  ["Do not apply 1 transdermal patch daily.","patch",1,"45890007"],
  ["Do not apply 1 patch daily.","patch",1,undefined],
  ["Do not apply 2 g daily.","g",2,undefined],
  ["Do not apply 1 transdermal patch orally daily.","patch",1,"26643006"]
 ] as const)for(const s of [direction,med+" "+direction,direction+" "+med])verify(s,c=>{
  const rows=c.stages.flatMap(x=>x.administrations),f=rows.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).filter(a=>a.polarity==="negate");
  expect(f).toHaveLength(1);expect(f[0].predicate.codings?.some(x=>x.code==="738991002")).toBe(true);
  expect(f[0].args.filter(a=>a.role==="amount").map(a=>a.quantity)).toEqual([expect.objectContaining({unit,value})]);
  expect(f[0].args.filter(a=>a.role==="route").map(a=>a.coding?.code)).toEqual(route?[route]:[]);
  expect(f[0].args.filter(a=>a.role==="time").map(a=>a.coding?.code)).toEqual(["QD"]);
  expect(nextDueDosesDetailed(c,q).map(x=>x.time.slice(11,16))).toEqual(s===direction?[]:["12:00","12:00"]);
  expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(s===direction?0:4);
 });
 for(const o of [{unitMap:{"transdermal patch":"g"}},{routeMap:{transdermal:"78421000"}}] as const){
  const c=parseSig("Do not apply 1 transdermal patch daily.",o).meta.canonical.course!;
  const f=c.stages.flatMap(x=>x.administrations).flatMap(a=>a.syntax?.instructionGraph?.actions??[]);
  expect(f.find(a=>a.polarity==="negate")?.args.some(a=>a.role==="route"&&a.coding?.code==="45890007")).toBe(false);
 }
});

it("keeps an instruction's true calendar interval and positions without applying them to a separate medication",()=>{
 const med="Take 2 tablets at noon.";
 for(const [local,kind,weeks,days] of [
   ["Do not apply 1 transdermal patch every Monday.","apply",1,["mon"]],
   ["Do not operate machinery every other Monday.","operate",2,["mon"]],
   ["Wash hands every Monday and Thursday.","wash",1,["mon","thu"]],
   ["Do not operate machinery on Monday.","operate",undefined,["mon"]]
 ] as const)for(const s of [local,med+" "+local,local+" "+med])verify(s,c=>{
  const rows=c.stages.flatMap(x=>x.administrations),all=rows.flatMap(x=>x.syntax?.instructionGraph?.actions??[]);
  const owners=all.filter(a=>kind==="apply"?a.predicate.codings?.some(x=>x.code==="738991002"):a.predicate.lemma===kind);
  expect(owners).toHaveLength(1);const [owner]=owners;
  expect(owner.polarity==="negate").toBe(kind!=="wash");
  const time=owner.args.filter(a=>a.role==="time");
  expect(time.filter(a=>a.normalized==="recurrence-interval").map(a=>a.quantity)).toEqual(weeks?[{value:weeks,unit:"wk"}]:[]);
  expect(time.filter(a=>a.relation==="on").map(a=>a.normalized)).toEqual(days);
  expect(nextDueDosesDetailed(c,q).map(x=>x.time.slice(11,16))).toEqual(s===local?[]:["12:00","12:00"]);
  expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(s===local?0:4);
 });
});

it("distinguishes a count per day, a measured interval and a named morning on the same signed action",()=>{
 for(const [frequency,expected] of [
   ["twice a day",[{normalized:"BID",coding:expect.objectContaining({code:"BID"})}]],
   ["two to three times a day",[{normalized:"frequency/d",quantity:{range:{low:2,high:3}}}]],
   ["every twelve hours",[{normalized:"recurrence-interval",quantity:{value:12,unit:"h"}}]],
   ["every other morning",[{normalized:"recurrence-interval",quantity:{value:2,unit:"d"}},{normalized:"MORN"}]]
 ] as const)for(const separated of [true,false]){
   const clause="Do not apply 1 patch "+frequency+".",s=separated?"Take 2 tablets at noon. "+clause:clause;
   verify(s,c=>{
    const r=c.stages.flatMap(x=>x.administrations),negative=r.flatMap(a=>a.syntax?.instructionGraph?.actions??[]).filter(f=>f.polarity==="negate");
    expect(negative).toHaveLength(1);expect(negative[0].args.filter(a=>a.role==="time")).toMatchObject(expected);
    expect(nextDueDosesDetailed(c,q).map(x=>x.time.slice(11,16))).toEqual(separated?["12:00","12:00"]:[]);
    expect(calculateTotalUnits({...q,dosage:c}).totalUnits).toBe(separated?4:0);
   });
 }
});
