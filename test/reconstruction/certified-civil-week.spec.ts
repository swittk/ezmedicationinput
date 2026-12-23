import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:7,durationUnit:"d" as const,timeZone:"UTC",limit:4};
const carriers=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
type Check={s:string;qty:number;supply:number;dates:string[];clock?:number;roundtrip?:boolean};
const cases:Check[]=[
 {s:"Take 1 tablet every other Monday at noon",qty:1,supply:1,dates:["01-04","01-18","02-01","02-15"],clock:12,roundtrip:true},
 {s:"Take 2 tablets alternate days",qty:2,supply:8,dates:["01-04","01-06","01-08","01-10"],roundtrip:true},
 {s:"Take 1 tablet every other Monday through Wednesday at noon",qty:1,supply:3,dates:["01-04","01-05","01-06","01-18"],clock:12},
 {s:"Take 1 tablet at noon Thursday through Monday",qty:1,supply:5,dates:["01-04","01-07","01-08","01-09"],clock:12},
 {s:"Take 1 tablet once weekly on Monday through Wednesday",qty:1,supply:1,dates:["01-04","01-11","01-18","01-25"]}];
it.each(cases)("preserves the original civil cycle and the actual number of visits: $s",c=>{
 const check=(w:any)=>{const q=importCanonicalCourse(w).stages.flatMap(s=>s.administrations)[0].amounts[0].quantity;
 expect([q.value,q.unit]).toEqual([c.qty,"tab"]);expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(c.supply);
 const ds=nextDueDoses(w,env);expect(ds.map(x=>new Date(x).toISOString().slice(5,10))).toEqual(c.dates);
 if(c.clock!==undefined)expect(ds.map(x=>new Date(x).getUTCHours())).toEqual(ds.map(()=>c.clock));};
 const p=parseSig(c.s);expect(p.meta.leftoverText).toBeFalsy();
 for(const w of carriers(p)){check(w);if(c.roundtrip)for(const locale of ["en","th"] as const){
 const t=formatSig(w,"long",{locale,realizationMode:"normalized"}),fresh=parseSig(t,{locale});expect(fresh.meta.leftoverText,t).toBeFalsy();
 for(const c of carriers(fresh))check(c);}}
});
it.each(["Take 1 tablet every other weekday","Take 1 tablet other Monday","Take 1 tablet every other tablet","Take 1 tablet every other Monday through 5 tablets"])("does not turn a different right operand into an obligatory week cycle: %s",s=>{
 for(const d of carriers(parseSig(s))) expect(nextDueDoses(d,env)).toEqual([]);
});