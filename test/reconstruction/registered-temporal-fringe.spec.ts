import {describe,it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
import {recognize} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {checkBoundedGrammar,boundedPort,oneOf,disjointUnion,deriveBinary,literal} from "../../src/composition/bounded";
import {ParserState} from "../../src/parser-state";import{tokenize}from"../../src/parser";
const settings={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:6};
function views(raw:string,verify:(w:any)=>void){
 const p=parseSig(raw);expect(p.meta.leftoverText,raw).toBeFalsy();
 for(const w of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
   verify(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),q=parseSig(label,{locale});
    expect(q.meta.leftoverText,label).toBeFalsy();verify(q.fhirNext);}
 }
}
describe("the original slot intersection applies to the actual fringe of a coordinated constituent",()=>{
 it.each(["Take 1 tablet at 08:00 and at 20:00 on Monday.","On Monday at 08:00 and at 20:00 take 1 tablet.","At 08:00 and at 20:00 on Monday take 1 tablet.",
  "รับประทานครั้งละ 1 เม็ด เวลา 08:00 และ เวลา 20:00 ในวันจันทร์"])("keeps the clocks, weekday and authentic recipient: %s",s=>views(s,w=>{
   const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m).toHaveLength(1);
   expect(m[0].schedule?.recurrence?.clocks).toEqual(["08:00:00","20:00:00"]);expect(m[0].schedule?.recurrence?.dayOfWeek).toEqual(["mon"]);
   expect(calculateTotalUnits({...settings,dosage:w}).totalUnits).toBe(2);
 }));
 it.each(["Take 1 tablet orally 3 times every 2 weeks at noon on Monday, Tuesday and Wednesday.",
  "รับประทานครั้งละ 1 เม็ด 3 ครั้ง ทุก 2 สัปดาห์ ตอนเที่ยง ในวันจันทร์, วันอังคาร และ วันพุธ."])("receives the real shared cadence and position before all named days: %s",s=>views(s,w=>{
   const m=importCanonicalCourse(w).stages[0].administrations[0],r=m.schedule?.recurrence;
   expect([r?.frequency,r?.period,r?.periodUnit,r?.anchors,r?.dayOfWeek]).toEqual([3,2,"wk",["NOON"],["mon","tue","wed"]]);
   expect(calculateTotalUnits({...settings,dosage:w}).totalUnits).toBe(3);
   expect(nextDueDoses(w,settings).map(x=>new Date(x).toISOString().slice(0,16))).toEqual(["04","05","06","18","19","20"].map(d=>"2027-01-"+d+"T12:00"));
 }));
 it("a genuine shared adjunct is carried into each OR arm, not an extra independent dose",()=>views("On Monday at 08:00 or at 20:00 take 2 tablets.",w=>{
   const a=importCanonicalCourse(w).stages[0].administrations;
   expect(a.map(m=>m.schedule?.recurrence?.clocks)).toEqual([["08:00:00"],["20:00:00"]]);
   for(const m of a){const c=m.choice!;expect(m.schedule?.recurrence?.dayOfWeek).toEqual(["mon"]);expect(calculateTotalUnits({...settings,dosage:w,alternativeChoices:{[c.groupId]:c.branchId}}).totalUnits).toBe(2);}
 }));
 it("never takes an unrelated prescription's weekday or overwrites another genuine occupied time slot",()=>views(
    "Take 1 tablet at 08:00 and at 20:00 on Monday. Take 2 tablets at noon on Tuesday.",w=>{
     const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);expect(m.map(x=>x.amounts?.[0]?.quantity?.value)).toEqual([1,2]);
     expect(m.map(x=>x.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"],["tue"]]);expect(m[1].schedule?.recurrence?.clocks??[]).toEqual([]);
     expect(calculateTotalUnits({...settings,dosage:w}).totalUnits).toBe(4);
 }));
 it("shares only the installed genuine support license and keeps the anchored list bounded as authored positions grow",()=>{
   const bare=boundedPort<{foo:boolean},number>("test.original-role",{foo:oneOf(true,false)}),uninstalled=disjointUnion({id:"missing",port:bare,selectedInputs:"both",realize:()=>1});
   const alias=deriveBinary({id:"alias-unlicensed",left:bare,right:bare,out:bare,assign:{foo:literal(true)},compatibleOperandsOf:uninstalled,selectedInputs:"both",realize:()=>1});
   const negative=checkBoundedGrammar({lexicalPorts:[],phraseRules:[alias]});expect(negative.rows[0].issues.join(" ")).toMatch(/genuinely installed/);
   let previous=0,previousGrowth=0;
   for(const n of [2,4,8,16,32,64,128]){const times=Array.from({length:n},(_,i)=>String((i/60)|0).padStart(2,"0")+":"+String(i%60).padStart(2,"0"));
    const text="Take 1 tablet at "+times.join(" and at ")+" on Monday from 2027-01-04 through 2027-01-31, maximum 3 tablets per day.",tokens=tokenize(text,{});
    const x=recognize.withSourceCertificate({state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]});
    expect(x.sourceCertificate!.supported).toBe(true);const t=x.best(completedUtterance)?.value.members[0].synsem.head.schedule!;
    expect(t.timeOfDay).toEqual(times.map(t=>t+":00"));expect(t.dayOfWeek).toEqual(["mon"]);expect(t.boundsStart).toBe("2027-01-04");expect(t.boundsEnd).toBe("2027-01-31");
    expect(t.maxDosePerPeriod?.[0]?.amount).toBe(3);// Once the long-list relation is active, doubling the number of added
    // members may double its work, not square it. The two-position form
    // also has genuine competing fronted/bounded parses; its one-off
    // work is not an invariant about every new clinical registration.
    const attempts=x.metrics.binaryAttempts,growth=attempts-previous;
    if(n>=16)expect(growth).toBeLessThanOrEqual(2*previousGrowth);
    previous=attempts;previousGrowth=growth;
    expect(x.metrics.maxCellWidth).toBeLessThanOrEqual(4);}
 });
});
