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
