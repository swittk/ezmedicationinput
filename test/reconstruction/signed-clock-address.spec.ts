import {expect,it} from "vitest";
import {calculateTotalUnits,evaluateMedicationCondition,formatSig,importCanonicalCourse,nextDueDoses,parseSig,toFhirR5Dosages} from "../../src";
const from="2027-01-04T00:00:00Z",query={from,orderedAt:from,timeZone:"UTC",durationValue:7,durationUnit:"d" as const,limit:6};
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(d=>JSON.parse(JSON.stringify(d)));
function checkAll(source:string,expected:{clocks:string[];withheld?:string;target:string;method:string}){
 function check(w:any,label:string){
  const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
  const meds=a.filter(m=>m.amounts?.length),frames=a.flatMap(m=>m.syntax?.instructionGraph?.actions??[]);
  const signed=frames.filter(f=>f.polarity==="negate"&&f.predicate.lemma===expected.method);
  expect(signed,label).toHaveLength(1);expect(signed[0].args,label).toEqual(expect.arrayContaining([
    expect.objectContaining({role:"time",normalized:expected.target,relation:"on"}),expect.objectContaining({role:"object"})]));
  for(const m of meds){expect(m.amounts?.[0].quantity,label).toMatchObject({value:1,unit:"tab"});expect(m.conditionAllocationUnresolved).not.toBe(true);
   if(m.schedule?.recurrence?.clocks?.includes(expected.withheld!))expect(m.predicate,label).toMatchObject({kind:"not",condition:{kind:"state",finding:{code:"404640003"}}});
   else expect(m.predicate,label).toBeUndefined();}
  for(const dizzy of [false,true]){
   const evaluateCondition=(c:Parameters<typeof evaluateMedicationCondition>[0])=>{const p=c.kind==="not"?c.condition:c;
    expect(p,label).toMatchObject({kind:"state",finding:{code:"404640003"}});return evaluateMedicationCondition(c,p.kind==="state"?{[p.name]:dizzy}:{});};
   const active=expected.clocks.filter(c=>!dizzy||c!==expected.withheld);
   expect(calculateTotalUnits({...query,dosage:w,evaluateCondition}).totalUnits,label).toBe(active.length*7);
   expect(nextDueDoses(w,{...query,evaluateCondition}).map(t=>t.slice(11,19)),label).toEqual(Array.from({length:6},(_,i)=>active[i%active.length]));
  }
 }
 const labels=new Set<string>();for(const w of wires(parseSig(source))){check(w,source);for(const locale of ["en","th"]as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(labels.has(label))continue;labels.add(label);
  const p=parseSig(label,{locale});expect(p.meta.leftoverText,label).toBeFalsy();for(const v of wires(p))check(v,label);
 }}
}
const base="Take 1 tablet at 8 AM and 8 PM. ";
const standard={clocks:["08:00:00","20:00:00"],target:"20:00:00",method:"take",withheld:"20:00:00"};
it.each(["If dizzy, do not take the dose at 8 PM.","Do not take the dose at 8 PM if dizzy."])("binds only the addressed original clock: %s",s=>checkAll(base+s,standard));
it("keeps an expressly different Medication Method as a nonadministering warning, not a missing dose or a hold on another medicine",()=>checkAll(
 base+"If dizzy, do not instill the dose at 8 PM.",{...standard,method:"instill",withheld:undefined}));
it("retains a signed clock operand disjoint from every original selected point",()=>checkAll(base+"If dizzy, do not take the dose at 10 PM.",
 {...standard,target:"22:00:00",withheld:undefined}));
it("retains the other two genuine clocks rather than duplicating the selected middle visit",()=>checkAll(
 "Take 1 tablet at 06:00, 12:00 and 21:00. If dizzy, do not take the dose at 12:00.",{...standard,clocks:["06:00:00","12:00:00","21:00:00"],target:"12:00:00",withheld:"12:00:00"}));

it.each([false,true])("retains both genuine Methods and a single signed warning with either neighbor order: %s",reversed=>{
 const a="take 1 tablet at 8 AM and 8 PM",b="instill 2 drops at noon";
 const source=(reversed?b+" and "+a:a+" and "+b)+". If dizzy, do not take the dose at 8 PM.";
 function check(w:any){
  const all=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),med=all.filter(m=>m.amounts?.length);
  expect(med.map(m=>m.amounts[0].quantity.value)).toEqual(reversed?[2,1,1]:[1,1,2]);
  expect(all.flatMap(m=>m.syntax?.instructionGraph?.actions??[]).filter(f=>f.polarity==="negate"&&f.predicate.lemma==="take")).toHaveLength(1);
  for(const m of med){if(m.schedule?.recurrence?.clocks?.includes("20:00:00"))expect(m.predicate).toMatchObject({kind:"not",condition:{finding:{code:"404640003"}}});else expect(m.predicate).toBeUndefined();}
  expect(()=>calculateTotalUnits({...query,dosage:w,evaluateCondition:()=>true})).toThrow(expect.objectContaining({code:"incompatible-dose-units"}));
 }
 const cold=new Set<string>();for(const w of wires(parseSig(source))){check(w);for(const locale of ["en","th"] as const){
  const label=formatSig(w,"long",{locale,realizationMode:"normalized"});if(cold.has(label))continue;cold.add(label);
  for(const v of wires(parseSig(label,{locale})))check(v);
 }}
});
