import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,nextDueDoses,calculateTotalUnits} from "../src";
import {describe,it,expect} from "vitest";
import {timeDomain,compatibleDomains,alternativeDomain} from "../src/composition/grammar/temporal/domain";
import {timeSlots} from "../src/composition/grammar/temporal/values";
import type {HpsgScheduleFeature} from "../src/hpsg/signature";
import {FhirDayOfWeek} from "../src/types";
import {lexInput} from "../src/lexer/lex";
import {annotateLexTokens} from "../src/lexer/meaning";
import {ParserState} from "../src/parser-state";
import {clauseProjectionDependencies} from "../src/parser";
import {recognize} from "../src/composition/registry";
import {programPort} from "../src/composition/domain";
describe("finite temporal alternative frontier",()=>{
 it("preserves every admitted or rejected intersection, including opposing calendar endpoints",()=>{
  const choices:HpsgScheduleFeature[]=[{dayOfWeek:[FhirDayOfWeek.Monday]},{timingReference:"previous-weekday-complement"},
   {boundsStart:"2027-01-04"},{boundsStart:"2027-05-01"},{boundsEnd:"2027-05-01"},{boundsEnd:"2027-01-05"},
   {dayOfWeek:[FhirDayOfWeek.Tuesday]},{timeOfDay:["08:00"]},{timeOfDay:["21:00"]}];
  const domains=choices.flatMap(s=>[undefined,"procedure" as const,"administration" as const].map(attachmentClass=>timeDomain({...s,attachmentClass},timeSlots(s))));
  for(const a of domains)for(const b of domains)for(const host of domains){
   if(a.slots!==b.slots)continue;const f=alternativeDomain(a,b);
   // A group with mutually exclusive host requirements is never a legal shared adjunct.
   if(f)expect(compatibleDomains(host,f)).toBe(compatibleDomains(host,a)&&compatibleDomains(host,b)&&!!(host.accepts&a.accepts&b.accepts));
  }
 });
 it("selects each original timed weekday branch in every carrier and its own EN/TH",()=>{
  const p=parseSig("Take 1 tablet at noon on Monday or Tuesday or Friday");
  const when={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:1,durationValue:2,durationUnit:"d" as const};
  function eligible(dosage:Parameters<typeof nextDueDoses>[0]){
   const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations);
   expect(rows.map(a=>a.schedule?.recurrence?.dayOfWeek?.[0])).toEqual(["mon","tue","fri"]);
   for(const [i,day] of [4,5,8].entries()){
    const {groupId,branchId}=rows[i].choice!,q={...when,alternativeChoices:{[groupId]:branchId}};
    expect(nextDueDoses(dosage,q)[0]).toContain("2027-01-0"+day+"T12:00");
    expect(calculateTotalUnits({...q,dosage}).totalUnits).toBe(i===2?0:1);
   }
  }
  for(const input of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
   const d=JSON.parse(JSON.stringify(input));eligible(d);
   for(const locale of ["en","th"] as const){const cold=parseSig(formatSig(d,"long",{locale,realizationMode:"normalized"}),{locale});expect(cold.meta.leftoverText).toBeFalsy();eligible(cold.fhirNext);}
  }
 });
 it("realizes the complete original clock list without retaining every prefix's branch history",()=>{
  for(const n of [2,4,8,16]){
   const hours=Array.from({length:n},(_,k)=>String(k+1).padStart(2,"0")+":00");
   const input="Take 1 tablet "+hours.map(h=>"at "+h).join(" or ");
   const rawTokens=lexInput(input),tokens=annotateLexTokens(rawTokens),state=new ParserState(input,tokens);
   const r=recognize({state,rawTokens,tokens,limit:tokens.length,dateSpans:[],clinicalCache:{},deps:clauseProjectionDependencies(state),project:false});
   const result=r.best(programPort)!.value;
   expect(result.members.map(a=>a.synsem.head.schedule?.timeOfDay?.[0].slice(0,5))).toEqual(hours);
   expect(result.links.length).toBe(n-1);
  }
 });
});
