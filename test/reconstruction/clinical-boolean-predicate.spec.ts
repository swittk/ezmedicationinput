import {expect,it} from "vitest";
import {calculateTotalUnits,evaluateMedicationCondition,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages,type MedicationCondition} from "../../src";
const base={orderedAt:"2027-01-04T00:00:00Z",from:"2027-01-04T00:00:00Z",timeZone:"UTC",durationUnit:"d" as const,durationValue:2};
function presentations(source:string){
 const raw=parseSig(source),course=raw.meta.canonical.course!;
 return [raw,...(["en","th"] as const).map(locale=>parseSig(formatSig(course,"long",{locale,realizationMode:"normalized"}),{locale}))].flatMap(p=>
  [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhir,p.course)].map(w=>structuredClone(w)));
}
type Values=Readonly<Record<string,boolean|number>>;
function verify(source:string,shape:object,cases:readonly (readonly [Values,number])[],independent=0){
 for(const dosage of presentations(source)){
  const rows=importCanonicalCourse(dosage).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
  expect(rows).toHaveLength(independent?2:1);
  expect(rows[0].predicate).toMatchObject(shape);expect(rows[0].asNeeded).not.toBe(true);
  if(independent)expect(rows[1].predicate).toBeUndefined();
  for(const [observations,total] of cases){
   const test={...base,evaluateCondition:(p:MedicationCondition)=>evaluateMedicationCondition(p,{...observations})};
   expect(calculateTotalUnits({...test,dosage}).totalUnits).toBe(total);
   // Only the genuine qualifying dose can occur at noon; a distinct 08:00
   // prescription is active in both branches when present.
   const visits=nextDueDoses(dosage,{...test,limit:4}).filter(t=>t.slice(0,10)<"2027-01-06");
   expect(visits.filter(t=>t.includes("T12:00:00"))).toHaveLength(total===independent?0:2);
  }
 }
}
const named=(name:string,operation:string,value:number,unit?:string)=>({kind:"measurement",name,operation,value,...(unit?{unit}:{})});
it("only the immediately preceding original measurement owns the unstated name and unit; another medicine is independent",()=>{
 verify("Only if SBP > 100 mmHg and below 160, take 1 tablet at noon. Take 2 tablets at 08:00.",
 {kind:"all",conditions:[named("sbp","gt",100,"mmHg"),named("sbp","lt",160,"mmHg")]},
 [[{sbp:100},4],[{sbp:120},6],[{sbp:160},4]],4);
 verify("Take 1 tablet at noon only if glucose < 70 or > 180.",{kind:"any",conditions:[named("glucose","lt",70),named("glucose","gt",180)]},
 [[{glucose:69},2],[{glucose:100},0],[{glucose:181},2]]);
});
it("explicit Boolean precedence, an actual enclosing pair and a genuine signed operator remain clinically different",()=>{
 const a=named("sbp","lt",90),b=named("hr","lt",60),c=named("iop","gt",25);
 const table=[[{sbp:80,hr:90,iop:10},2],[{sbp:110,hr:50,iop:30},2],[{sbp:110,hr:50,iop:10},0]] as const;
 verify("Take 1 tablet at noon if SBP < 90 or HR < 60 and IOP > 25.",{kind:"any",conditions:[a,{kind:"all",conditions:[b,c]}]},table);
 verify("Take 1 tablet at noon if (SBP < 90 or HR < 60) and IOP > 25.",{kind:"all",conditions:[{kind:"any",conditions:[a,b]},c]},[
  [{sbp:80,hr:90,iop:10},0],[{sbp:110,hr:50,iop:30},2],[{sbp:110,hr:50,iop:10},0]]);
 verify("Take 1 tablet at noon; Do not take if SBP < 90 or HR < 60.",{kind:"not",condition:{kind:"any",conditions:[a,b]}},
 [[{sbp:80,hr:80},0],[{sbp:110,hr:50},0],[{sbp:110,hr:80},2]]);
});
it("a state, a missing variable, or an unrelated enclosed group cannot donate a variable to an incomplete comparison",()=>{
 for(const source of ["If dizzy and below 60. Take 1 tablet at noon.","If SBP > 100 and pain and below 160. Take 1 tablet at noon.","Only if below 60, take 1 tablet at noon."]){
  for(const w of presentations(source))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations).some(a=>a.amounts?.length)).toBe(false);
 }
});
it("retains each original operand and handle over a long local list without imposing an arbitrary sentence or measurement-count cutoff",()=>{
 for(const n of [2,8,32,64]){
  const source="Only if "+Array.from({length:n},(_,i)=>(i%2?"HR":"SBP")+" > "+i).join(" and ")+", take 1 tablet at noon.";
  const med=parseSig(source).meta.canonical.course!.stages[0].administrations[0];expect(med.predicate).toMatchObject({kind:"all",conditions:Array.from({length:n},(_,i)=>named(i%2?"hr":"sbp","gt",i))});
 }
});

it("spaces around a registered symbolic comparison change neither the clinical subjects nor the actual visit",()=>{
 verify("Take 1 tablet at noon only if SBP>160 AND HR>=60.",{kind:"all",conditions:[named("sbp","gt",160),named("hr","ge",60)]},[
  [{sbp:161,hr:60},2],[{sbp:160,hr:60},0],[{sbp:161,hr:59},0]]);
 verify("Take 1 tablet at noon if glucose<70 or >180.",{kind:"any",conditions:[named("glucose","lt",70),named("glucose","gt",180)]},
  [[{glucose:69},2],[{glucose:90},0],[{glucose:181},2]]);
 for(const malformed of ["HR!=60","HR<>60","HR>="]){
   const rx=parseSig("Take 1 tablet at noon if "+malformed+".").meta.canonical.course!;
   // Safe partial interpretation may retain the authored 1 and provisional
   // noon. None of these unsupported/incomplete operators may release it.
   expect(nextDueDoses(rx,{...base,limit:2})).toEqual([]);
   expect(()=>calculateTotalUnits({...base,dosage:rx})).toThrow();
 }
});
