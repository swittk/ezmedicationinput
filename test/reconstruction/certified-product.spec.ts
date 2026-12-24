import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,formatSig,toFhirR5Dosages,nextDueDoses,calculateTotalUnits} from "../../src";
import {recognize as readOriginal} from "../../src/composition/runtime-registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {measuredMemberPort} from "../../src/composition/grammar/action/certified";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const env={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:4};
function parse(text:string){const tokens=tokenize(text,{});return readOriginal({state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]});}
it.each([["Mix 1 sachet and drink at noon",[1],[12],2],["Mix 1 sachet then drink at noon. Mix 2 sachets and drink at 20:00",[1,2],[12,20],6],
 ["ผสม1 ซอง จากนั้นดื่มตอนเที่ยง",[1],[12],2]] as const)("the actual dispensing recipient takes the original preparation quantity, with no cross-site dose, in English/Thai: %s",(s,values,clocks,supply)=>{
 const p=parseSig(s);expect(p.meta.leftoverText).toBeFalsy();
 for(const seed of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  const original=JSON.parse(JSON.stringify(seed));
  const inspect=(d:typeof original)=>{
   const rows=importCanonicalCourse(d).stages.flatMap(s=>s.administrations);
   expect(rows.flatMap(a=>a.amounts?.map(x=>x.quantity.value)??[])).toEqual(values);
   expect(rows.flatMap(a=>a.amounts?.map(x=>x.quantity.unit)??[])).toEqual(values.map(()=>"sachet"));
   for(const r of rows){const g=r.syntax!.instructionGraph!,o=g.primaryOwnership!,b=o.dose!;
    expect(g.actions[o.administrationActionIndex!].predicate.lemma).toBe("drink");
    expect(g.actions[b.actionIndex].predicate.lemma).toBe("mix");
    expect(g.actions[b.actionIndex].args[b.argumentIndex].quantity?.value).toBe(r.amounts![0].quantity.value);}
   expect(calculateTotalUnits({...env,dosage:d}).totalUnits).toBe(supply);
   expect(nextDueDoses(d,env).slice(0,clocks.length).map(x=>new Date(x).getUTCHours())).toEqual(clocks);
  };
  inspect(original);
  for(const locale of ["en","th"] as const){const q=parseSig(formatSig(original,"long",{locale,realizationMode:"normalized"}),{locale});expect(q.meta.leftoverText).toBeFalsy();inspect(q.fhirNext);}
 }
});
it.each(["Mix 1 sachet or drink","Mix 1 sachet, drink","Mix 1 sachet then discard","Mix 1 sachet then do not drink",
 "Rinse 5 mL then drink","Mix 1 sachet then take 2 tablets","Mix 1 sachet then wash hands then drink"])
 ("does not transfer product across an alternative, an absent/wrong/occupied recipient or an intervening owner: %s",s=>{
  expect(parse(s).best(measuredMemberPort)).toBeUndefined();
 });
it("no standing Time can cross a prep original exterior to schedule its later recipient",()=>{
 const p=parseSig("At noon mix 1 sachet then drink");expect(p.meta.leftoverText).toBeFalsy();
 const check=(input:typeof p.fhirNext|NonNullable<typeof p.meta.canonical.course>|typeof p.fhir)=>{
  const ads=importCanonicalCourse(input).stages.flatMap(s=>s.administrations),patient=ads.find(a=>a.amounts?.length);
  expect(patient?.amounts?.[0].quantity).toMatchObject({value:1,unit:"sachet"});
  const g=patient?.syntax?.instructionGraph?.actions;
  expect(g?.find(f=>f.predicate.lemma==="mix")?.args.some(a=>a.role==="time")).toBe(true);
  expect(g?.find(f=>f.predicate.lemma==="drink")?.args.some(a=>a.role==="time")).toBe(false);
  expect(nextDueDoses(input,env)).toEqual([]);
 };
 for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  check(structuredClone(w));
  for(const locale of ["en","th"]){const cold=parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale});expect(cold.meta.leftoverText).toBeFalsy();check(cold.fhirNext);}
 }
});
it("N authentic producer→recipient pairs only fill their own quantities",()=>{
 let prior=0;for(const n of [2,4,8,16]){
  const s=Array.from({length:n},(_,i)=>"Mix "+(i+1)+" sachets and drink at noon").join(". ");
  const g=parse(s);expect(g.best(completedUtterance)?.value.members.map(m=>m.administration?.quantity.value)).toEqual(Array.from({length:n},(_,i)=>i+1));
  if(prior)expect(g.metrics.binaryAttempts).toBeLessThan(3*prior);prior=g.metrics.binaryAttempts;
 }
});

it.each(["Mix 1 sachet then as needed for pain drink","Mix 1 sachet then drink as needed for pain","Mix 1 sachet then as needed drink"])("preserves the original open recipient Need even when its actual amount comes from preparation: %s",s=>{
 const original=parseSig(s);
 const pain=s.indexOf("pain")!==-1;
 for(const carrier of [original.meta.canonical.course,original.fhir,original.fhirNext,toFhirR5Dosages(original.fhirNext)]){
  function check(d:any){
   const m=importCanonicalCourse(d).stages.flatMap(s=>s.administrations).filter(x=>x.amounts?.length);
   expect(m).toHaveLength(1);expect(m[0].asNeeded).toBe(true);expect(m[0].amounts![0].quantity.value).toBe(1);expect(m[0].amounts![0].quantity.unit).toBe("sachet");
   if(pain)expect(formatSig(d,"long",{locale:"en",realizationMode:"normalized"}).toLowerCase()).toContain("pain");
  }
  check(carrier);
  for(const locale of ["en","th"] as const){const cold=parseSig(formatSig(carrier,"long",{locale,realizationMode:"normalized"}),{locale});expect(cold.meta.leftoverText).toBeFalsy();check(cold.fhirNext);}
 }
});
it.each(["Mix 1 sachet then drink before surgery at noon","Mix 1 sachet then drink at noon before surgery"])("keeps the open Activity on the actual prepared-product recipient with its own independently selected clock: %s",s=>{
 function renderings(input:string,locale?:string){const p=parseSig(input,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
 const raw=renderings(s),labels=new Map<string,string>();
 for(const w of raw)for(const l of ["en","th"])labels.set(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l);
 for(const carrier of [...raw,...Array.from(labels,([s,l])=>renderings(s,l)).flat()]){
  const x=structuredClone(carrier),rows=importCanonicalCourse(x).stages.flatMap(s=>s.administrations);
  const med=rows.find(r=>r.amounts?.some(a=>a.quantity?.value===1&&a.quantity.unit==="sachet"))!;
  const graph=med.syntax!.instructionGraph!,ownership=graph.primaryOwnership!,b=ownership.dose!;
  const p=graph.actions[b.actionIndex],a=graph.actions[ownership.administrationActionIndex!];
  expect(p.predicate.lemma).toBe("mix");expect(p.args[b.argumentIndex].quantity?.value).toBe(1);
  expect(p.args.some(n=>n.role==="activity")).toBe(false);
  expect(a.predicate.lemma).toBe("drink");expect(a.args).toContainEqual(expect.objectContaining({role:"activity",relation:"before",text:"surgery"}));
  expect(nextDueDoses(x,env).slice(0,2).map(t=>new Date(t).getUTCHours())).toEqual([12,12]);
  expect(calculateTotalUnits({...env,dosage:x}).totalUnits).toBe(2);
 }
});
