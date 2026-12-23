import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const env={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:7,durationUnit:"d" as const,timeZone:"UTC",limit:4};
const carriers=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));
type Check={s:string;qty:number;supply:number;dates:string[];clock?:number;roundtrip?:boolean};
const cases:Check[]=[
 {s:"Take 1 tablet every Tuesday and Thursday",qty:1,supply:2,dates:["01-05","01-07","01-12","01-14"],roundtrip:true},
 {s:"Take 1 tablet every other Tuesday and Thursday at noon",qty:1,supply:2,dates:["01-05","01-07","01-19","01-21"],clock:12,roundtrip:true},
 {s:"Every other Tuesday and Thursday take 1 tablet",qty:1,supply:2,dates:["01-05","01-07","01-19","01-21"],roundtrip:true},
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
it.each([
 ["Take 2 tablets PO every other morning","tab",2,8,2,"d"],
 ["Instill 1 drop in both eyes four times a day for seven days","drop",1,56,1,"d"],
 ["Take 1 tablet twice a week","tab",1,2,1,"wk"],["Take 1 tablet twice an hour","tab",1,336,1,"h"]
] as const)("discharges the count denominator or the selected civil position, not another drug quantity: %s",(s,unit,amount,total,period,periodUnit)=>{
 function check(w:any){const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations)[0];
  expect(a.amounts[0].quantity).toMatchObject({value:amount,unit});
  expect(a.schedule?.recurrence).toMatchObject({period,periodUnit});
  expect(calculateTotalUnits({...env,dosage:w}).totalUnits).toBe(total);
  if(period===2)expect(nextDueDoses(w,env).map(t=>t.slice(5,16))).toEqual(["01-04T08:00","01-06T08:00","01-08T08:00","01-10T08:00"]);}
 for(const w of carriers(parseSig(s))){check(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),p=parseSig(label,{locale});expect(p.meta.leftoverText,label).toBeFalsy();for(const t of carriers(p))check(t);}}
});
it.each(["Take 1 tablet every other meal","Take 1 tablet every other immediately","twice a capsule","four times a wound"])("a non-period operand or an indeterminate meal cannot become an every-other-day medication: %s",s=>{
 for(const w of carriers(parseSig(s)))expect(nextDueDoses(w,env)).toEqual([]);
});

it.each(["Take 1 tablet every other Tuesday or Thursday","Every other Tuesday or Thursday, take 1 tablet"])("the original week multiplier covers the selected disjunct only: %s",s=>{
 const verify=(w:any)=>{const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
   expect(m.map(a=>a.schedule?.recurrence?.dayOfWeek)).toEqual([["tue"],["thu"]]);
   expect(()=>calculateTotalUnits({...env,dosage:w})).toThrow();
   for(const [i,x] of m.entries()){const c=x.choice!,q={...env,alternativeChoices:{[c.groupId]:c.branchId}};
     expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(1);
     expect(nextDueDoses(w,q).slice(0,2).map(d=>d.slice(5,10))).toEqual(i?["01-07","01-21"]:["01-05","01-19"]);}};
 for(const w of carriers(parseSig(s))){verify(w);for(const locale of ["en","th"] as const)
  for(const z of carriers(parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale})))verify(z);}
});
