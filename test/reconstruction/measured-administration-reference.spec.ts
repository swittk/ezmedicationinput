import {it,expect} from "vitest";
import {parseSig,formatSig,nextDueDosesDetailed,calculateTotalUnits,toFhirR5Dosages,importCanonicalCourse} from "../../src";
const q={orderedAt:"2027-01-01T08:00:00Z",from:"2027-01-01T08:00:00Z",timeZone:"UTC",limit:3,durationUnit:"d" as const,durationValue:14};
function wires(s:string,locale:"en"|"th"){const p=parseSig(s,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
function fresh(s:string,check:(w:any)=>void){const rows=wires(s,/[ก-๙]/u.test(s)?"th":"en");for(const w of rows){check(w);for(const l of ["en","th"]as const)for(const c of wires(formatSig(w,"long",{locale:l,realizationMode:"normalized"}),l))check(c);}}
function paired(w:any){const a=importCanonicalCourse(w).stages.flatMap(t=>t.administrations),m=a.find(m=>m.unresolvedFollowUpDose);
 expect(m?.amounts?.[0]?.quantity?.value).toBe(2);const f=m?.syntax?.instructionGraph?.actions.find(f=>f.args.some(a=>a.conceptId==="after-first-administration"));expect(f?.args.find(a=>a.role==="amount")?.quantity).toMatchObject({value:1,unit:"tab"});
 expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));return {m,f,a};}
it.each([
 ["Take 2 tablets once, then take 1 tablet 7 days after the first dose.",{value:7,unit:"d"}],
 ["รับประทาน 2 เม็ด ครั้งเดียว แล้วรับประทาน 1 เม็ด หลังครั้งแรก 7 วัน",{value:7,unit:"d"}],
 ["Take 2 tablets once. Then take 1 tablet 5-7 days after the first administration.",{range:{low:5,high:7},unit:"d"}],
 ["Take 2 tablets once. Then take 1 tablet 7 days after the first dose if nausea persists.",{value:7,unit:"d"}]
]as const)("retains the actual measured follow-up without treating an intended initial dose as observed: %s",(s,magnitude)=>fresh(s,w=>{
 const {f}=paired(w);expect(f?.args.find(a=>a.conceptId==="after-first-administration")?.quantity).toMatchObject(magnitude);
 for(const answer of [true,false])expect(nextDueDosesDetailed(w,{...q,evaluateCondition:()=>answer}).map(v=>[v.time.slice(11,16),v.administration.amounts?.[0]?.quantity?.value])).toEqual([["08:00",2]]);
}));
it.each(["Take 2 tablets at noon. Then take 1 tablet 7 days after the first dose. Take 3 capsules at 20:00.","Take 3 capsules at 20:00. Take 2 tablets at noon. Then take 1 tablet 7 days after the first dose."])("does not move a referenced action across a separately prescribed medicine: %s",s=>fresh(s,w=>{
 const {a}=paired(w);expect(a.find(m=>m.amounts?.[0]?.quantity?.value===3)?.unresolvedFollowUpDose).not.toBe(true);
 expect(nextDueDosesDetailed(w,q).map(v=>[v.time.slice(11,16),v.administration.amounts?.[0]?.quantity?.value])).toEqual([["12:00",2],["20:00",3],["12:00",2]]);
}));
it("a number, another time noun, or a missing preceding dose cannot create a planned visit",()=>{
 for(const s of ["Take 1 tablet 7 days after the first dose","Do not take 1 tablet 7 days after the first dose","7 days after the first dose"])for(const w of wires(s,"en"))expect(nextDueDosesDetailed(w,q)).toEqual([]);
});
