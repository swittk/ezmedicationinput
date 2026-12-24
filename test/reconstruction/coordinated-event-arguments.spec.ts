import {expect,it} from "vitest";
import {calculateTotalUnits,formatSig,importCanonicalCourse,nextDueDosesDetailed,parseSig,toFhirR5Dosages} from "../../src";
const day="2027-01-04T00:00:00Z",query={orderedAt:day,from:day,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:20,
 eventClock:{CM:"08:12",CV:"18:43",NOON:"12:07"}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>structuredClone(w));}
type Wire=ReturnType<typeof wires>[number];
function paths(s:string,check:(w:Wire)=>void){
 const p=parseSig(s);expect(p.meta.leftoverText).toBeFalsy();for(const w of wires(p)){
  check(w);for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"}),parsed=parseSig(label,{locale});
   expect(parsed.meta.leftoverText,label).toBeFalsy();for(const fresh of wires(parsed))check(fresh);}
 }
}
const clause="30 minutes before or 1 hour after";
function chosen(w:Wire,branch:number){
 const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),a=rows.filter(r=>r.choice);
 expect(new Set(a.map(r=>r.choice!.groupId)).size).toBe(1);
 const c=a[branch].choice!,q={...query,alternativeChoices:{[c.groupId]:c.branchId}};
 return {rows:a,days:nextDueDosesDetailed(w,q).filter(v=>v.time.startsWith("2027-01-04")).map(v=>[v.time.slice(11,16),v.administration.amounts?.[0].quantity?.value]),
  total:calculateTotalUnits({...q,dosage:w}).totalUnits};
}
it.each(["Take 1 tablet "+clause+" dinner",clause+" dinner, take 1 tablet"])("selects either original measured relation on the same real noun: %s",s=>paths(s,w=>{
 for(const [i,time] of ["18:13","19:43"].entries()){const v=chosen(w,i);
  expect(v.rows.map(r=>r.schedule?.recurrence?.offset)).toEqual([30,60]);expect(v.days).toEqual([[time,1]]);expect(v.total).toBe(7);}
}));
it("two genuinely governed meals belong in EACH selectable schedule, not in different branches",()=>paths("Take 1 tablet "+clause+" breakfast and dinner",w=>{
 for(const [i,times] of [["07:42","18:13"],["09:12","19:43"]].entries()){const v=chosen(w,i);
  expect(v.rows.map(r=>r.schedule?.recurrence?.anchors)).toEqual([["ACM","ACV"],["PCM","PCV"]]);
  expect(v.days).toEqual(times.map(t=>[t,1]));expect(v.total).toBe(14);}
}));
it("a third originally selected zero displacement stays an alternative, not an extra dose",()=>paths("Take 1 tablet "+clause+" or immediately before dinner",w=>{
 for(const [i,t] of ["18:13","19:43","18:43"].entries()){const v=chosen(w,i);
  expect(v.rows.map(r=>r.schedule?.recurrence?.offset)).toEqual([30,60,0]);expect(v.days).toEqual([[t,1]]);expect(v.total).toBe(7);}
}));
it("the conjunctive selector schedules both visits without inventing another medicine",()=>paths("Take 1 tablet 30 minutes before and 1 hour after dinner",w=>{
 const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
 expect(m.some(v=>v.choice)).toBe(false);expect(m.every(v=>v.schedule?.recurrence?.sharedCount?.sameAdministration)).toBe(true);
 expect(nextDueDosesDetailed(w,query).slice(0,2).map(d=>d.time.slice(11,16))).toEqual(["18:13","19:43"]);
 expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(14);
}));
it("a true dose budget restricts the chosen course without multiplying its occurrences",()=>paths("Take 1 tablet "+clause+" dinner for 3 doses",w=>{
 for(const [i,t] of ["18:13","19:43"].entries()){const v=chosen(w,i);expect(v.days).toEqual([[t,1]]);expect(v.total).toBe(3);}
}));
it("an independent noon dose is never inherited by either choice",()=>paths("Take 1 tablet "+clause+" dinner; take 2 tablets at noon",w=>{
 for(const [i,t] of ["18:13","19:43"].entries()){const v=chosen(w,i);expect(v.days).toEqual([["12:07",2],[t,1]]);expect(v.total).toBe(21);}
}));
it.each(["Take 1 tablet "+clause+" sleep","Take 1 tablet 30 minutes before or 2 capsules at dinner"])("does not coerce incompatible arguments into a joint recurring dose: %s",s=>{
 for(const w of wires(parseSig(s))){expect(nextDueDosesDetailed(w,query)).toEqual([]);expect(()=>calculateTotalUnits({...query,dosage:w})).toThrow();}
});
