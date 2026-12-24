import {expect,it} from "vitest";
import {parseSig,formatSig,importCanonicalCourse,calculateTotalUnits,toFhirR5Dosages,nextDueDoses} from "../../src";
const q={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",limit:50,durationValue:28,durationUnit:"d" as const};
function wires(source:string,locale?:"en"|"th"){
 const p=parseSig(source,{locale});expect(p.meta.leftoverText,source).toBeFalsy();
 return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
}
function all(source:string,check:(w:any)=>void){for(const w of wires(source)){
 check(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
 for(const cold of wires(label,locale))check(cold);}}}
it.each([
 ["กิน 1 เม็ด วันละครั้ง 7 วัน",7,"d",7,7],["Take 1 tablet twice daily 2 weeks",2,"wk",28,28],
 ["Take 1 tablet every 7 days 3 weeks",3,"wk",3,3],["Take 1 tablet daily for 7 days",7,"d",7,7]
] as const)("unmarked civil course is treatment length, not cadence: %s",(s,length,unit,supply,visits)=>all(s,w=>{
 const r=importCanonicalCourse(w).stages[0].administrations[0].schedule!.recurrence!;
 const span=r.courseLength!;expect([span.value,span.code??span.unit]).toEqual([length,unit]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(supply);
 expect(nextDueDoses(w,q)).toHaveLength(visits);}));
it("retains the stated dose and course if no frequency was ever authored",()=>all("กิน 1 เม็ด 7 วัน",w=>{
 const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});
 const span=a.schedule!.recurrence!.courseLength!;expect([span.value,span.code??span.unit]).toEqual([7,"d"]);expect(nextDueDoses(w,q)).toEqual([]);
 expect(()=>calculateTotalUnits({...q,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));}));
it.each([
 ["Instill 1 drop both eyes 1-2 times daily",1,2,1,"d",12],
 ["หยอดตาทั้งสองข้าง 1 หยด วันละ 1-2 ครั้ง",1,2,1,"d",12],
 ["Take 1 tablet one to three times a day",1,3,1,"d",9],
 ["Take 1 tablet 0 to 2 times a day",0,2,1,"d",6]
] as const)("classified frequency range owns its two bounds, not the amount: %s",(s,f,max,p,u,supply)=>all(s,w=>{
 const a=importCanonicalCourse(w).stages[0].administrations[0];expect(a.amounts[0].quantity.value).toBe(1);
 expect(a.schedule!.recurrence).toMatchObject({frequency:f,frequencyMax:max,period:p,periodUnit:u});
 expect(calculateTotalUnits({...q,durationValue:3,dosage:w})).toMatchObject({totalUnits:supply,quantityKind:"maximum"});}));
it("does not bind a frequency's two endpoints as a single dose into an empty per-target amount",()=>{
 const s="Spray into each nostril 1-2 times once daily.",w=parseSig(s).fhirNext;
 expect(importCanonicalCourse(w).stages.flatMap(x=>x.administrations).flatMap(x=>x.amounts??[])).toEqual([]);});

it("keeps the original Stop off-days out of the positive civil treatment length",()=>{
 // Seven consecutive 08:00 administrations, seven true off-days, then repeat.
 const ordered=Date.UTC(2027,0,4),dates=Array.from({length:28},(_,i)=>new Date(ordered+
    (Math.floor(i/7)*14+i%7)*86400000+8*3600000).toISOString().slice(0,16));
 all("Take 1 tablet at 08:00 for 7 days then stop for 1 week repeat",w=>{
   const local={...q,durationValue:49,limit:28};expect(nextDueDoses(w,local).map(d=>d.slice(0,16))).toEqual(dates);
   expect(calculateTotalUnits({...local,dosage:w})).toMatchObject({totalUnits:28,unit:"tab"});
 });
});
