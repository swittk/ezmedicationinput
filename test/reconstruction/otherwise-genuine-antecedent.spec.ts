import {expect,it} from "vitest";
import {parseSig,formatSig,toFhirR5Dosages,calculateTotalUnits,evaluateMedicationCondition} from "../../src";
const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)];
const epoch="2027-01-04T00:00:00Z";
it.each([
 ["If dizzy take 1 tablet at noon; otherwise take 2 tablets at bedtime.",2,4],
 ["Unless dizzy take 1 tablet at noon, otherwise take 2 tablets at bedtime.",4,2],
 ["Take 1 tablet at noon if dizzy. Else take 2 tablets at bedtime.",2,4],
 ["If dizzy do not take 3 tablets, otherwise take 2 tablets at bedtime.",0,4],
 ["ถ้าเวียนศีรษะ กิน 1 เม็ด ตอนเที่ยง มิฉะนั้น กิน 2 เม็ด ก่อนนอน",2,4]
] as const)("binds only the original alternative to the opposite actual condition: %s",(source,yes,no)=>{
 const result=parseSig(source);
 const check=(parsed:typeof result)=>{for(const dosage of wires(parsed))for(const [present,total] of [[true,yes],[false,no]] as const){
  const r=calculateTotalUnits({dosage,from:epoch,orderedAt:epoch,timeZone:"UTC",durationValue:2,durationUnit:"d",evaluateCondition:q=>evaluateMedicationCondition(q,{dizzy:present,dizziness:present,"เวียนศีรษะ":present})});
  expect(r.totalUnits).toBe(total);
 }};
 check(result);
 for(const w of wires(result))for(const locale of ["en","th"] as const){const label=formatSig(w,"long",{locale,realizationMode:"normalized"});check(parseSig(label,{locale}));}
});
it.each(["Otherwise take 3 tablets at noon.","Take 1 tablet at noon. Otherwise take 3 tablets at bedtime.","If florn take 1 tablet; otherwise take 3 tablets.","If dizzy take 1 tablet at noon. Wash hands. Otherwise take 3 tablets."])("does not invent an antecedent or an unconditional alternative: %s",s=>{
 const p=parseSig(s);expect(p.fhir.some(d=>d.doseAndRate?.some(r=>r.doseQuantity?.value===3))).toBe(false);
});
