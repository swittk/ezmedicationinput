import {expect,it} from 'vitest';
import {calculateTotalUnits,formatSig,parseSig,nextDueDosesDetailed,toFhirR5Dosages,FhirPeriodUnit,importCanonicalCourse} from '../../src';
const order='2026-01-01T18:00:00Z',settings={from:order,orderedAt:order,timeZone:'UTC',durationValue:10,durationUnit:FhirPeriodUnit.Day,limit:60};
function wires(s:string,locale:string){const p=parseSig(s,{locale});return [p.meta.canonical!.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));}
function all(s:string,assert:(w:ReturnType<typeof wires>[number])=>void){for(const w of wires(s,'en')){assert(w);for(const l of ['en','th'])for(const v of wires(formatSig(w,'long',{locale:l,realizationMode:'normalized'}),l))assert(v);}}
const source='From 3 days after treatment start until 7 days after treatment start: Take 1 tablet at noon.';
const hold=(n:number)=>'No doses from treatment start until '+n+' days after treatment start.';
const dates=(w:ReturnType<typeof wires>[number])=>nextDueDosesDetailed(w,settings).map(x=>x.time.slice(0,10));
it.each([[3,false],[3,true],[4,false],[4,true]] as const)('applies a %s-day medication-free clause, preposed=%s',(n,first)=>{
 all(first?hold(n)+' '+source:source+' '+hold(n),w=>{
 const d=n===3?[5,6,7,8]:[6,7,8];expect(dates(w)).toEqual(d.map(i=>'2026-01-0'+i));expect(calculateTotalUnits({...settings,dosage:w}).totalUnits).toBe(d.length);
 const ms=importCanonicalCourse(w).stages.flatMap(x=>x.administrations);expect(ms.flatMap(x=>x.amounts?.map(a=>a.quantity?.value)??[])).toEqual([1]);
 expect(ms.flatMap(x=>x.syntax?.instructionGraph?.actions??[]).some(f=>f.predicate.lemma==='withhold-administration'&&f.args.some(a=>a.role==='time'&&a.text?.length))).toBe(true);
 });
});
it('keeps two distinct active sections on either side of an explicit empty interval',()=>{
 all('From treatment start until 2 days after treatment start: Take 1 tablet at 08:00. From 4 days after treatment start until 6 days after treatment start: Take 2 tablets at noon. No doses from 2 days after treatment start until 4 days after treatment start.',w=>{
 expect(dates(w)).toEqual(['2026-01-02','2026-01-03','2026-01-06','2026-01-07']);expect(calculateTotalUnits({...settings,dosage:w}).totalUnits).toBe(6);
 });
});
it('does not convert a real interior exclusion into a restarted elapsed schedule',()=>{
 all('From treatment start until 7 days after treatment start: Take 1 tablet every 8 hours. No doses from 2 days after treatment start until 4 days after treatment start.',w=>{
 expect(dates(w)).toEqual([]);expect(importCanonicalCourse(w).stages.flatMap(x=>x.administrations.flatMap(a=>a.amounts??[])).map(a=>a.quantity.value)).toEqual([1]);
 });
});

it.each([
 ["Take 2 capsules at 08:00. Days 3–5: Take 1 tablet at noon. Withhold administration on days 1–2.",[7,3,0]],
 ["Days 1–5: Take 1 tablet at noon; Take 2 tablets at 20:00. Withhold administration on days 1–2.",[0,3,3]],
 ["Week 1: Take 1 tablet at noon; Week 2: Take 2 tablets at noon.",[0,7,0]],
] as const)("keeps the original course and its preceding independent medication apart: %s",(s,expected)=>{
 const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:50};
 function read(source:string,locale:string){const p=parseSig(source,{locale});expect(p.meta.leftoverText,source).toBeFalsy();return [p.meta.canonical!.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
 function check(w:ReturnType<typeof read>[number]){
  const due=nextDueDosesDetailed(w,q).filter(v=>Date.parse(v.time)<Date.parse("2027-01-11T00:00:00Z"));
  expect(["08:00","12:00","20:00"].map(h=>due.filter(v=>v.time.slice(11,16)===h).length)).toEqual(expected);
  for(const v of due)expect(v.administration.amounts?.[0]?.quantity?.value).toBe(v.time.slice(11,16)==="12:00"?1:2);
 }
 for(const w of read(s,"en")){check(w);for(const l of ["en","th"])for(const r of read(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(r);}
});
