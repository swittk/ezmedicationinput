import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,importCanonicalCourse,calculateTotalUnits,nextDueDosesDetailed} from "../../src";
const from="2027-01-04T00:00:00Z",opts={from,orderedAt:from,timeZone:"UTC",durationValue:2,durationUnit:"d" as const,limit:4};
const wire=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(q=>JSON.parse(JSON.stringify(q)));
function check(s:string,f:(v:any)=>void){const p=parseSig(s);expect(p.meta.leftoverText,s).toBeFalsy();for(const v of wire(p)){f(v);for(const locale of ["en","th"] as const){const l=formatSig(v,"long",{locale,realizationMode:"normalized"}),r=parseSig(l,{locale});expect(r.meta.leftoverText,l).toBeFalsy();wire(r).forEach(f);}}}
const rows=(v:any)=>importCanonicalCourse(v).stages.flatMap(s=>s.administrations);
it("delimits genuine independent temporal modifiers of one recipient without inventing a sibling administration",()=>check("Instill 2 drops in the right eye daily, at 8 am",v=>{
 const [m]=rows(v);expect(m.target?.coding?.[0].code).toBe("1290032005");expect(m.amounts[0].quantity).toMatchObject({value:2,unit:"drop"});
 expect(m.schedule?.recurrence).toMatchObject({period:1,periodUnit:"d",clocks:["08:00:00"]});
 expect(calculateTotalUnits({...opts,dosage:v}).totalUnits).toBe(4);
}));
it("retains source of each member when only the second site has stated timing",()=>check("Instill 1 drop in the left eye and right 2 drops daily, at 8 am",v=>{
 expect(rows(v).map(m=>[m.target?.coding?.[0]?.code,m.amounts[0].quantity.value])).toEqual([["1290031003",1],["1290032005",2]]);
 const visits=nextDueDosesDetailed(v,opts);expect(visits).toHaveLength(4);
 for(const visit of visits)expect([visit.time.slice(11,16),visit.administration.target?.coding?.[0]?.code,visit.administration.amounts[0].quantity.value]).toEqual(["08:00","1290032005",2]);
 expect(()=>calculateTotalUnits({...opts,dosage:v})).toThrowError(expect.objectContaining({code:"timing-required"}));
}));
it("does not erase an explicit count or either conflicting authored clock",()=>check("Take 1 tablet once daily, at 08:00 and at 20:00",v=>{
 const m=rows(v)[0];expect(m.amounts[0].quantity).toMatchObject({value:1,unit:"tab"});expect(m.schedule?.recurrence).toMatchObject({frequency:1,period:1,periodUnit:"d",clocks:["08:00:00","20:00:00"]});expect(()=>calculateTotalUnits({...opts,dosage:v})).toThrowError(expect.objectContaining({code:"frequency-clock-count-conflict"}));
}));
it.each([["Take 1 tablet daily, at noon on Monday",1],["Take 1 tablet at 08:00, 20:00",4],["Take 1 tablet at 08:00, take 2 tablets at 18:00",6]] as const)("distinguishes genuine role intersection, clock list and independent regimens: %s",(s,sum)=>check(s,v=>{expect(calculateTotalUnits({...opts,dosage:v}).totalUnits).toBe(sum);}));
it("leaves a disjunction selectable without making both appointments mandatory",()=>check("Take 1 tablet daily, at noon or at 20:00",v=>{
 const arms=rows(v).filter(m=>m.choice);expect(arms).toHaveLength(2);expect(()=>calculateTotalUnits({...opts,dosage:v})).toThrow();
 const clocks=arms.map(m=>{const c=m.choice!,q={...opts,alternativeChoices:{[c.groupId]:c.branchId}};expect(calculateTotalUnits({...q,dosage:v}).totalUnits).toBe(2);return nextDueDosesDetailed(v,q)[0].time.slice(11,16);});
 expect(clocks.sort()).toEqual(["12:00","20:00"]);
}));
it("keeps signed weekday exclusion separate from a positive second Time",()=>check("Take 1 tablet daily, skip on Tuesday",v=>{expect(calculateTotalUnits({...opts,dosage:v}).totalUnits).toBe(1);expect(nextDueDosesDetailed(v,opts).every(d=>new Date(d.time).getUTCDay()!==2)).toBe(true);}));
it("a hard boundary is not a temporal delimiter",()=>{const q=parseSig("Take 1 tablet daily; at 08:00");expect(rows(q.fhirNext).some(m=>m.amounts?.length&&m.schedule?.recurrence?.clocks?.includes("08:00:00"))).toBe(false);});

const guardedPair="If SBP < 90, take 1 tablet orally every morning and 3 tablets orally every evening";
const independentPulse="If pulse < 60, take 2 tablets orally every evening";
it.each([", ","; "].flatMap(sep=>[true,false].map(pairFirst=>({sep,pairFirst}))))
 ("a complete independent IF owns its own medication, not the preceding clock: $sep, pair first $pairFirst",({sep,pairFirst})=>{
 const source=(pairFirst?[guardedPair,independentPulse]:[independentPulse,guardedPair]).join(sep),when={MORN:"08:00",EVE:"18:00"};
 const verify=(v:any)=>{const all=rows(v).filter(r=>r.amounts?.length);
  expect(all.map(r=>[r.amounts![0].quantity.value,r.route?.coding?.[0]?.code,r.predicate?.kind==="measurement"?r.predicate.name:undefined,r.schedule?.recurrence?.anchors])).toEqual(
   (pairFirst?[[1,"sbp","MORN"],[3,"sbp","EVE"],[2,"pulse","EVE"]]:[[2,"pulse","EVE"],[1,"sbp","MORN"],[3,"sbp","EVE"]]).map(([dose,obs,pos])=>[dose,"26643006",obs,[pos]]));
  for(const sbp of [89,90])for(const pulse of [59,60]){
   const query={...opts,durationValue:1,eventClock:when,evaluateCondition:(p:import("../../src").MedicationCondition)=>p.kind==="measurement"&&p.operation==="lt"&&(p.name==="sbp"?sbp:pulse)<p.value};
   expect(calculateTotalUnits({...query,dosage:v}).totalUnits).toBe((sbp<90?4:0)+(pulse<60?2:0));
   const actual=nextDueDosesDetailed(v,query).filter((d:any)=>d.time.startsWith("2027-01-04")).map((d:any)=>d.time.slice(11,16)+":"+d.administration.amounts[0].quantity.value).sort();
   expect(actual).toEqual([...(sbp<90?["08:00:1","18:00:3"]:[]),...(pulse<60?["18:00:2"]:[])].sort());
  }
 };
 const labels=new Map<string,string>();for(const w of wire(parseSig(source))){verify(w);for(const locale of ["en","th"]){
  const l=formatSig(w,"long",{locale,realizationMode:"normalized"});labels.set(locale+"|"+l,locale);
 }}
 for(const [key,locale] of labels)for(const w of wire(parseSig(key.slice(key.indexOf("|")+1),{locale})))verify(w);
});
