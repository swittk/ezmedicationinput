import {it,expect} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,toFhirR5Dosages,calculateTotalUnits,nextDueDoses} from "../../src";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {recognize} from "../../src/composition/registry";import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:16,eventClock:{PCM:"08:15",NOON:"12:00"}};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
it.each([
 ["On 6 Jan 2027 take 1 tablet after breakfast.",1,["2027-01-06T08:15"]],
 ["At 08:00 take 1 tablet on Monday.",1,["2027-01-04T08:00"]],
 ["From 5 Jan 2027 take 2 tablets at noon daily until 7 Jan 2027.",6,["2027-01-05T12:00","2027-01-06T12:00","2027-01-07T12:00"]],
 ["ตั้งแต่วันที่ 5/1/2570 รับประทาน 2 เม็ด วันละครั้ง ตอนเที่ยง ถึงวันที่ 7/1/2570",6,["2027-01-05T12:00","2027-01-06T12:00","2027-01-07T12:00"]]
] as const)("only independent positions on opposite sides of the same original head select one schedule: %s",(source,n,expected)=>{
 const locale=/^[ก-๛]/u.test(source)?"th":"en",p=parseSig(source,{locale});
 function check(w:any){expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(n);expect(nextDueDoses(w,q).filter(v=>v<"2027-01-11").map(v=>v.slice(0,16))).toEqual(expected);}
 expect(p.meta.leftoverText).toBeFalsy();for(const w of wires(p)){check(w);for(const lang of ["en","th"]){const l=formatSig(w,"long",{locale:lang,realizationMode:"normalized"}),p=parseSig(l,{locale:lang});for(const d of wires(p))check(d);}}
});
it.each(["At noon take 2 tablets at bedtime.","On Monday take 1 tablet on Tuesday.","From 5 Jan 2027 take 2 tablets from 8 Jan 2027."])("does not overwrite an occupied slot: %s",source=>{for(const w of wires(parseSig(source))){expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(a=>a.amounts?.length)).toBe(false);}});
it("prospective source incidence is bounded by actual eligible footprints, not opposing arbitrary lengths",()=>{
 let reference:number[]|undefined;
 for(const n of [1,32,128]){const source="From 5 Jan 2027 take 1 tablet daily until 9 Jan 2027 maximum 3 "+"of ".repeat(n)+"tablets per day.",options={locale:"en"};
 const tokens=tokenize(source,options),ctx={tokens,state:new ParserState(source,tokens),limit:tokens.length,dateSpans:[],options},o=recognize.withSourceCertificate(ctx);
 const rows=o.sourceCertificate!.rows.filter(r=>r.id==="time.action-selects-left-roles"||r.id==="time.action-complementary-right-roles");const factors=rows.map(r=>Number(r.pairFactor));expect(factors).toHaveLength(2);for(const [index,factor] of factors.entries()){expect(factor).toBeGreaterThan(0);expect(factor).toBeLessThanOrEqual([3,1160][index]);} if(reference)expect(factors).toEqual(reference);else reference=factors;
 expect(o.sourceCertificate!.supported).toBe(true);expect(o.best(completedUtterance)?.value.members.some(a=>a.administration)).toBe(true);}
});

it("independent original recipients do not cross-share calendar roles or time windows",()=>{
 for(const n of [1,2,4,8,16,32]){
  const source=Array.from({length:n},(_,i)=>"On Monday take "+(i+1)+" tablets at noon.").join(" ");
  const options={locale:"en"},tokens=tokenize(source,options),ctx={tokens,limit:tokens.length,state:new ParserState(source,tokens),options},x=recognize.withSourceCertificate(ctx);
  const a=x.best(completedUtterance)!.value.members;expect(a).toHaveLength(n);
  for(const m of a)expect(m.synsem.head.schedule).toMatchObject({dayOfWeek:["mon"],when:["NOON"]});
  expect(x.metrics.binaryAttempts).toBeLessThanOrEqual(16*n);expect(x.metrics.maxCellWidth).toBeLessThanOrEqual(3);}
});
