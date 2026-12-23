import {projectProgram} from "../../src/composition/projection";
import {selectedUtteranceClauseSigns} from "../../src/hpsg/utterance-model";
import{it,expect}from"vitest";
import {parseSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,formatSig} from "../../src";
import {install,families} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
const order="2027-01-04T00:00:00Z",env={orderedAt:order,from:order,timeZone:"UTC",durationValue:2,durationUnit:"d" as const,eventClock:{PCM:"08:00",PCV:"19:00"}};
function views(input:string,verify:(w:any)=>void){
 const p=parseSig(input);expect(p.meta.leftoverText).toBeFalsy();
 for(const w of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  verify(w);for(const locale of ["en","th"]as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),re=parseSig(label,{locale});expect(re.meta.leftoverText,label).toBeFalsy();verify(re.fhirNext);}
 }
}
it.each(["At 08:00 and at 20:00 take 1 tablet.","เวลา 08:00 และ เวลา 20:00 รับประทานครั้งละ 1 เม็ด"])("keeps joint clocks and the real patient's original amount: %s",raw=>views(raw,w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(a).toHaveLength(1);expect(a[0].schedule?.recurrence?.clocks).toEqual(["08:00:00","20:00:00"]);
 expect(a[0].amounts?.[0].quantity.value).toBe(1);expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(4);
}));
it.each(["On Monday or on Tuesday, take 2 tablets.","ในวันจันทร์ หรือ ในวันอังคาร รับประทานครั้งละ 2 เม็ด"])("preserves true alternatives in original date order: %s",raw=>views(raw,w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(a).toHaveLength(2);
 expect(a.map(m=>m.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"],["tue"]]);
 for(const m of a){expect(m.amounts?.[0].quantity.value).toBe(2);const c=m.choice!;
  expect(calculateTotalUnits({...env,dosage:w,alternativeChoices:{[c.groupId]:c.branchId}}).totalUnits).toBe(2);}
}));
it("the optional comma finishes the genuine introductory list without splitting the following prescription",()=>views("On Monday and on Tuesday, take 2 tablets.",w=>{
 const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(a).toHaveLength(1);
 expect(a[0].schedule?.recurrence?.dayOfWeek).toEqual(["mon","tue"]);expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(4);
}));
it("a preparation or negative instruction must not become a scheduled positive dose; a separate true dose remains separate",()=>{
 for(const s of ["At 08:00 or at 20:00 mix 1 sachet.","At 08:00 or at 20:00 do not take 2 tablets."]){
  const p=parseSig(s),a=importCanonicalCourse(p.fhirNext).stages.flatMap(s=>s.administrations);
  expect(a.filter(m=>m.choice&&m.amounts?.length)).toHaveLength(0);
 }
 const p=parseSig("Take 3 capsules at noon. At 08:00 and at 20:00 take 1 tablet.");
 const a=importCanonicalCourse(p.fhirNext).stages.flatMap(s=>s.administrations);
 expect(a.map(m=>m.amounts?.[0].quantity.value)).toEqual([3,1]);expect(a[1].schedule?.recurrence?.clocks).toEqual(["08:00:00","20:00:00"]);
});
it("the prefix starts only at a real region and carries one typed original position through its own marker",()=>{
 const parse=install(families,[completedUtterance]);let previous=0;
 for(const n of [2,4,8,16,32]){const times=Array.from({length:n},(_,i)=>"08:"+String(i+1).padStart(2,"0"));
  const raw="At "+times.join(" and at ")+", take 1 tablet.",tokens=tokenize(raw,{}),r=parse({state:new ParserState(raw,tokens),tokens,limit:tokens.length,dateSpans:[]});
  expect(r.best(completedUtterance)?.value.members[0].synsem.head.schedule?.timeOfDay).toEqual(times.map(t=>t+":00"));
  expect(r.metrics.maxCellWidth).toBeLessThanOrEqual(5);if(previous)expect(r.metrics.binaryAttempts).toBeLessThan(previous*2.7);previous=r.metrics.binaryAttempts;
 }
});
it("retains the common trailing prescription and only its own source clock on each elided OR arm",()=>{
 const clocks=Array.from({length:32},(_,i)=>"01:"+String(i).padStart(2,"0")),raw="At "+clocks.join(" or at ")+", take 1 tablet.";
 const tokens=tokenize(raw,{}),ctx={tokens,state:new ParserState(raw,tokens),limit:tokens.length,dateSpans:[]};
 const selected=install(families,[completedUtterance])(ctx).best(completedUtterance)!;
 const signs=selectedUtteranceClauseSigns(projectProgram(ctx,selected))!;
 expect(signs).toHaveLength(32);const set=new Set(clocks);
 for(let i=0;i<signs.length;i++){const indices=new Set(signs[i]!.consumedTokenIndices),written=tokens.filter(t=>indices.has(t.index)).map(t=>t.original);
   expect(written.filter(t=>set.has(t))).toEqual([clocks[i]]);expect(written).toContain("tablet");
   expect(signs[i]!.synsem.head.schedule?.timeOfDay).toEqual([clocks[i]+":00"]);}
});
