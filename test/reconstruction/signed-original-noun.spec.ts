import {expect,it} from "vitest";
import {parseSig,formatSig,calculateTotalUnits,importCanonicalCourse,toFhirR5Dosages,nextDueDoses} from "../../src";
const q={from:"2027-01-04T00:00:00Z",orderedAt:"2027-01-04T00:00:00Z",durationValue:2,durationUnit:"d" as const,timeZone:"UTC",limit:2,eventClock:{MORN:"08:00",NOON:"12:00"}};
function wires(p:ReturnType<typeof parseSig>){return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(x=>JSON.parse(JSON.stringify(x)));}
it.each([
 ["Do not chew the zorbix. Take 1 tablet at noon.","chew","negate"],
 ["Take 1 tablet at noon. Do not open a zorbix.","open","negate"],
 ["Avoid zorbix. Take 1 tablet at noon.","avoid",undefined],
 ["Do not take zorbix. Take 1 tablet at noon.","take","negate"],
 ["กิน 1 เม็ด ตอนเที่ยง. ห้ามเคี้ยว zorbix.","chew","negate"],
] as const)("retains only the actual warning Object and independent regimen: %s",(src,pred,polarity)=>{
 const check=(w:any)=>{
  const meds=importCanonicalCourse(w).stages.flatMap(s=>s.administrations),frames=meds.flatMap(m=>m.syntax?.instructionGraph?.actions??[]);
  // For a dual-use action the unspecified named item may be an ordinary
  // object or a medication theme. Neither supplies a recognized medication
  // code or an executable quantity for the negative instruction.
  // The complete original NP may include its own written article.
  const names=["zorbix",...(/the zorbix/i.test(src)?["the zorbix"]:/a zorbix/i.test(src)?["a zorbix"]:[])];
  const args=frames.filter(f=>f.args.some(a=>names.indexOf(a.text)>=0&&(a.role==="object"||a.role==="theme")));
  expect(args).toHaveLength(1);expect(args[0].predicate.lemma).toBe(pred);expect(args[0].polarity).toBe(polarity);
  expect(args[0].args.find(a=>names.indexOf(a.text)>=0)?.coding).toBeUndefined();
  expect(meds.flatMap(m=>m.amounts?.map(a=>a.quantity.value)??[])).toEqual([1]);
  expect(calculateTotalUnits({...q,dosage:w}).totalUnits).toBe(2);expect(nextDueDoses(w,q).map(t=>t.slice(11,16))).toEqual(["12:00","12:00"]);};
 for(const w of wires(parseSig(src))){check(w);for(const locale of ["en","th"]){const l=formatSig(w,"long",{locale,realizationMode:"normalized"});for(const v of wires(parseSig(l,{locale})))check(v);}}
});
it.each(["Do not unknown take 3 tablets. Take 1 tablet at noon.","Withhold zorbix. Take 1 tablet at noon.","Do not (zorbix. Take 1 tablet at noon."])("a missing target or open operator cannot use the Object right: %s",src=>{
 for(const w of wires(parseSig(src)))expect(importCanonicalCourse(w).stages.flatMap(s=>s.administrations.flatMap(a=>a.amounts??[]))).toHaveLength(0);
});

it("a noun admitted only on specific original concepts cannot be issued by an uncovered word",()=>{
 for(const w of wires(parseSig("No zorbix. Take 1 tablet at noon."))){
  const fs=importCanonicalCourse(w).stages.flatMap(s=>s.administrations.flatMap(a=>a.syntax?.instructionGraph?.actions??[]));
  expect(fs.some(f=>f.predicate.lemma==="avoid"&&f.args.some(a=>a.text==="zorbix"))).toBe(false);
 }
});
