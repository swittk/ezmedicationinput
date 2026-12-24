import {expect,it}from "vitest";import {calculateTotalUnits,evaluateMedicationCondition,formatSig,importCanonicalCourse,parseSig,toFhirR5Dosages}from "../../src";
const source="Instill 1 drop in the right eye at 08:00 and 2 drops in the left eye at 20:00. ";
const query={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",timeZone:"UTC",durationValue:2,durationUnit:"d" as const},code="418363000";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)));
it.each([
 ["If itchy, withhold the right eye drops.",4,"right"],["Withhold the left eye drops if itchy.",2,"left"],["If itchy, withhold the drops in the right eye.",4,"right"],["If itchy, withhold the right ear drops.",6,"foreign"]
] as const)("keeps the scoped presentation with its original recipient, not its neighbor: %s",(tail,positive,side)=>{
 const check=(w:any)=>{const a=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(m=>m.amounts?.length);expect(a.map(m=>m.amounts[0].quantity?.value)).toEqual([1,2]);
  for(const on of [false,true]){
   const seen:string[]=[];const total=calculateTotalUnits({...query,dosage:w,evaluateCondition:p=>{const v=p.kind==="not"?p.condition:p;if(v.kind!=="state")throw Error("unrecognized predicate");expect(v.finding?.code).toBe(code);seen.push(v.finding!.code!);return evaluateMedicationCondition(p,{[v.name]:on});}});
   expect(total.totalUnits).toBe(on?positive:6);if(side!=="foreign")expect(seen.length).toBeGreaterThan(0);
  }};
 for(const raw of wires(parseSig(source+tail))){check(raw);for(const locale of ["en","th"]as const){const label=formatSig(raw,"long",{locale,realizationMode:"normalized"}),cold=parseSig(label,{locale});expect(cold.meta.leftoverText).toBeFalsy();for(const w of wires(cold))check(w);}}
});

for(const wording of ["withhold the drops in","do not instill in"])it.each([
 ["both eyes","right eye","selective",4],["right eye","both eyes","whole",2],
 ["left eye","right eye","separate",2],["both ears","right eye","separate",4],
] as const)("uses true containment, opposed original sites and partial overlap ("+wording+"): %s versus %s",(site,hold,kind,baseline)=>{
 const text="Instill 1 drop in the "+site+" at 08:00 daily for 2 days. If itchy, "+wording+" the "+hold+".";
 const check=(w:any)=>{
  const med=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(m=>m.amounts?.length)!;
  const get=(on:boolean)=>calculateTotalUnits({...query,dosage:w,evaluateCondition:p=>{const v=p.kind==="not"?p.condition:p;if(v.kind!=="state"||v.finding?.code!==code)throw Error("unexpected clinical guard");return evaluateMedicationCondition(p,{[v.name]:on});}}).totalUnits;
  expect(get(false)).toBe(baseline);
  if(kind==="selective"){expect(med.conditionTarget?.site?.coding?.code).toBe("1290032005");expect(med.conditionAllocationUnresolved).toBe(true);
    expect(()=>get(true)).toThrowError(expect.objectContaining({code:"condition-allocation-unresolved"}));}
  else {expect(med.conditionAllocationUnresolved).not.toBe(true);expect(get(true)).toBe(kind==="whole"?0:baseline);}
 };
 for(const raw of wires(parseSig(text))){check(raw);for(const locale of ["en","th"]as const){const cold=parseSig(formatSig(raw,"long",{locale,realizationMode:"normalized"}),{locale});for(const w of wires(cold))check(w);}}
});
it("retains a dated selective hold on the original subsite instead of cancelling the complete bilateral course",()=>{
 const text="Instill 1 drop in both eyes daily at 08:00. Skip the right eye drops on Mondays.";
 const check=(w:any)=>{const m=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).find(x=>x.amounts?.length)!;
  expect(m.target?.coding?.[0]?.code).toBe("40638003");expect(m.excludedWeekdays??[]).toEqual([]);
  expect(m.conditionAllocationUnresolved).toBe(true);expect(m.conditionTarget?.site?.coding?.code).toBe("1290032005");expect(m.conditionTarget?.excludedWeekdays).toEqual(["mon"]);};
 for(const raw of wires(parseSig(text))){check(raw);for(const locale of ["en","th"]as const)for(const w of wires(parseSig(formatSig(raw,"long",{locale,realizationMode:"normalized"}),{locale})))check(w);}
});
