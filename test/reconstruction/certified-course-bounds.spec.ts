import {expect,it} from "vitest";
import {parseSig,importCanonicalCourse,calculateTotalUnits,nextDueDoses,formatSig,toFhirR5Dosages} from "../../src";
import {install,families} from "../../src/composition/registry";
import {certifiedTimePort,certifiedTemporalGrammar} from "../../src/composition/grammar/temporal/certified";
import {standingTime} from "../../src/composition/grammar/temporal/intersection";
import {measuredMemberPort} from "../../src/composition/grammar/action/certified-ports";
import {requireLexicalWork} from "../../src/composition/bounded";
import {tokenize} from "../../src/parser";
import {ParserState} from "../../src/parser-state";
const options={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:30};
const chart=install(families,[certifiedTimePort,standingTime,measuredMemberPort]);
function read(s:string){const tokens=tokenize(s,{});return chart({state:new ParserState(s,tokens),tokens,limit:tokens.length,dateSpans:[]});}
const when=(d:number,h:number)=>Date.UTC(2027,0,d,h);
const days=(n:number,hours:number[])=>Array.from({length:n},(_,i)=>hours.map(h=>when(4+i,h))).flat();
const week=(a:string[])=>a.map(Date.parse).filter(t=>t<when(11,0));
const empty:readonly number[]=[];
const examples=[
 {s:"Take 1 tablet every 8 hours for 3 doses.",supply:3,due:[when(4,0),when(4,8),when(4,16)],count:3},
 {s:"Take 1 tablet every 8 hours for up to 3 doses.",supply:3,due:[when(4,0),when(4,8),when(4,16)],upper:3},
 {s:"Take 1 tablet for up to 3 doses.",supply:3,due:empty,upper:3},
 {s:"Take 2 tablets every 8 hours up to 3 doses per day.",supply:42,due:days(7,[0,8,16]),visits:3},
 {s:"Take 2 tablets every 8 hours, maximum 3 tablets per day.",supply:14,due:days(7,[0]),units:3},
 {s:"Take 1 tablet every 8 hours, maximum 2 times per day.",supply:14,due:days(7,[0,8]),visits:2},
 {s:"Take 1 tablet every 8 hours, maximum 3 tablets per day.",supply:21,due:days(7,[0,8,16]),units:3},
 {s:"Take 1 tablet daily for 2 days.",supply:2,due:days(2,[9]),duration:2}
];
function check(raw:any,c:typeof examples[number]){
 const p=JSON.parse(JSON.stringify(raw)),rows=importCanonicalCourse(p).stages.flatMap(s=>s.administrations);
 const row=rows.find(r=>r.amounts?.some(a=>a.quantity.unit==="tab"))!;
 expect(row).toBeDefined();
 const repeat=row.schedule?.recurrence;
 expect(repeat?.count).toBe(c.count);expect(repeat?.countMax).toBe(c.upper);expect(repeat?.occurrenceCap?.max).toBe(c.visits);
 const cap=row.limits?.find(l=>l.scope==="period")?.amount;expect(cap?.value).toBe(c.units);if(c.units)expect(cap?.unit).toBe("tab");
 if(c.duration){expect(repeat?.courseLength?.value).toBe(c.duration);expect(repeat?.courseLength?.code??repeat?.courseLength?.unit).toBe("d");}
 const due=nextDueDoses(p,options);expect(c.upper||c.count||c.duration?due.map(Date.parse):week(due)).toEqual(c.due);
 expect(calculateTotalUnits({...options,dosage:p}).totalUnits).toBe(c.supply);
}
it.each(examples)("keeps exact vs maximum visit count, course span and actual medicine caps on all original and own-label carriers: $s",c=>{
 const p=parseSig(c.s);expect(p.meta.leftoverText).toBeFalsy();
 for(const raw of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
  check(raw,c);const d=JSON.parse(JSON.stringify(raw));
  for(const locale of ["en","th"] as const){const cold=parseSig(formatSig(d,"long",{locale,realizationMode:"normalized"}),{locale});expect(cold.meta.leftoverText).toBeFalsy();
   for(const x of [cold.meta.canonical.course,cold.fhir,cold.fhirNext,toFhirR5Dosages(cold.fhirNext)])check(x,c);}
 }
});
it.each(["for 3 tablets","for 2-3 doses","for half doses","maximum 0 tablets per day","maximum 1-3 tablets per day",
 "maximum 3 tablets per morning","3 doses","maximum 3 tablets","total 3 days","for 3 doses for 2 doses"])("does not manufacture scalar bounds from an incompatible noun, measure, dimension or unresolved head: %s",s=>{
 expect(read(s).best(standingTime)).toBeUndefined();
});
it("the actual projected bound points to the selected owner's original extent, and never changes an adjacent independently measured program",()=>{
 const source="Take 1 tablet every 8 hours for 3 doses",m=read(source).best(measuredMemberPort)!.value,b=m.synsem.valence.temporal?.constraints?.find(c=>c.value.count===3)!;
 expect(b.owner).toBe(m.administration!.owner);expect(source.slice(b.sourceRange.start,b.sourceRange.end)).toBe("for 3 doses");
 for(const t of [source+". Take 2 tablets at noon.","Take 2 tablets at noon. "+source+"."]){
  const p=parseSig(t);for(const raw of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]){
   const d=JSON.parse(JSON.stringify(raw));expect(calculateTotalUnits({...options,dosage:d}).totalUnits).toBe(17);
   expect(week(nextDueDoses(d,options))).toHaveLength(10);}}
 for(const t of ["Wash hands for 30 minutes. Take 1 tablet at noon.","Take 1 tablet at noon. Wash hands for 30 minutes."]){
  const p=parseSig(t),q=JSON.parse(JSON.stringify(p.fhirNext));expect(calculateTotalUnits({...options,dosage:q}).totalUnits).toBe(7);expect(week(nextDueDoses(q,options))).toEqual(days(7,[12]));}
});
it("the same occupied course/count/limit slots reject repetition or overwrite in any genuine operand order",()=>{
 const parts=["every 8 hours","for 2 days","for 3 doses"];for(const a of parts)for(const b of parts)for(const c of parts)if(a!==b&&b!==c&&a!==c){
   const t=read([a,b,c].join(" ")).best(standingTime)!.value;
   expect(t.schedule).toMatchObject({period:8,periodUnit:"h",duration:2,durationUnit:"d",count:3});}
 expect(requireLexicalWork(certifiedTemporalGrammar).ports.every(p=>!p.issues.length)).toBe(true);
});

it.each(["Take 1 tablet daily for 2 to 3 days.","รับประทานครั้งละ 1 เม็ด วันละครั้ง เป็นเวลา 2 ถึง 3 วัน."])("the same registered ascending magnitude supplies the true course span, including own wording: %s",s=>{
 const p=parseSig(s);expect(p.meta.leftoverText).toBeFalsy();
 for(const r of [p.meta.canonical.course,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])for(const locale of ["en","th"] as const){
  const c=parseSig(formatSig(JSON.parse(JSON.stringify(r)),"long",{locale,realizationMode:"normalized"}),{locale});expect(c.meta.leftoverText).toBeFalsy();
  const range=c.meta.canonical.course!.stages[0].administrations[0].schedule?.recurrence?.courseLengthRange;
  expect(range?.low.value).toBe(2);expect(range?.high?.value).toBe(3);expect(calculateTotalUnits({...options,dosage:c.fhirNext}).totalUnits).toBe(3);
 }
 expect(read("for 3 to 2 days").best(standingTime)).toBeUndefined();
});
