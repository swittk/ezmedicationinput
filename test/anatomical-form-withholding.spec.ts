import {describe,it,expect} from "vitest";
import {calculateTotalUnits,FhirPeriodUnit,formatSig,importCanonicalCourse,parseSig,toFhirR5Dosages} from "../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:7,durationUnit:FhirPeriodUnit.Day,timeZone:"UTC"};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];}
function inspect(text:string,check:(p:ReturnType<typeof wires>[number])=>void){
 const raw=parseSig(text);expect(raw.meta.leftoverText,text).toBeFalsy();
 for(const x of wires(raw)){check(x);for(const locale of ["en","th"]){const label=formatSig(x,"long",{locale,realizationMode:"normalized"}),again=parseSig(label,{locale});expect(again.meta.leftoverText,label).toBeFalsy();for(const y of wires(again))check(y);}}
}
describe("form and anatomical site jointly select the real beneficiary of a signed calendar",()=>{
 it.each([", then "," then "])("retains both weekday Hold occurrences and the other positive eye: %s",connector=>{
   const text="Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00. Skip the drops in the right eye on Mondays"+connector+"skip the drops in the right eye on Fridays.";
   inspect(text,w=>{const [right,left]=importCanonicalCourse(w).stages[0].administrations;
     expect([right.schedule?.recurrence?.clocks,left.schedule?.recurrence?.clocks]).toEqual([["08:00:00"],["20:00:00"]]);
     expect(right.excludedWeekdays).toEqual(["mon","fri"]);expect(left.excludedWeekdays??[]).toEqual([]);
     const g=right.syntax?.instructionGraph!;
     expect(g.actions.map(a=>[a.predicate.semanticClass,a.args.find(t=>t.role==="object")?.normalized,a.args.find(t=>t.role==="site")?.coding?.code,a.args.find(t=>t.role==="time")?.normalized])).toEqual([["withhold-administration","drop","1290032005","mon"],["withhold-administration","drop","1290032005","fri"]]);
     expect(g.relations?.map(r=>[r.kind,r.fromActionIndex,r.toActionIndex])).toEqual([["then",0,1]]);
     expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(12);
   });
 });
 it("depends on the selected original dose *form* even when both anatomical identities coincide",()=>{
  inspect("Apply 1 patch to the right arm at 08:00 and apply 1 drop to the right arm at 20:00. Skip the drops in the right arm on Friday.",w=>{
    const [patch,drop]=importCanonicalCourse(w).stages[0].administrations;
    expect(patch.amounts?.[0].quantity?.unit).toBe("patch");expect(drop.amounts?.[0].quantity?.unit).toBe("drop");
    expect(patch.excludedWeekdays??[]).toEqual([]);expect(drop.excludedWeekdays).toEqual(["fri"]);
  });
 });
 it("selects the later conjunct without transferring its quantity or clock to the first",()=>{
  inspect("Instill 1 drop in the left eye at 20:00 and 2 drops in the right eye at 08:00. Skip the drops in the right eye on Monday.",w=>{
    const [a,b]=importCanonicalCourse(w).stages[0].administrations;expect(a.amounts?.[0].quantity?.value).toBe(1);expect(b.amounts?.[0].quantity?.value).toBe(2);
    expect(a.excludedWeekdays??[]).toEqual([]);expect(b.excludedWeekdays).toEqual(["mon"]);expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(19);
  });
 });
 it.each(["patches in the right eye","drops in the left ear","drops in the unclassified site"])("never binds by one matching feature: %s",target=>{
   const input="Instill 1 drop in the right eye at 08:00 and 1 drop in the left eye at 20:00. Skip the "+target+" on Mondays.";
   const p=parseSig(input);for(const w of wires(p))for(const s of importCanonicalCourse(w).stages)for(const m of s.administrations)expect(m.excludedWeekdays??[]).toEqual([]);
 });
});
