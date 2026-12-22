import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const query = {timeZone:"UTC",orderedAt:"2027-01-01",from:"2027-01-01",durationValue:2,durationUnit:"d" as const,
  limit:2,frequencyDefaults:{byFrequency:{"freq:1/d":["09:00"]}}};
const product:ParseOptions = { instructionConceptMap:{"rescue spray":{role:AdviceArgumentRole.Object,display:"rescue spray"}} };
function views(s:string,o?:ParseOptions) {
  const p=parseSig(s,o);
  return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(w=>JSON.parse(JSON.stringify(w)) as typeof w);
}
it.each([
  ["Wait 5 minutes before using the nasal spray, then spray 2 sprays in each nostril daily","using the nasal spray","before","spray","09:00",8,undefined],
  ["Wait 5 minutes after using the nasal spray, then take 2 capsules at noon","using the nasal spray","after","cap","12:00",4,undefined],
  ["Wait 5 minutes before using the rescue spray, then spray 2 sprays in each nostril daily","using the rescue spray","before","spray","09:00",8,product],
  ["รอ 5 นาที ก่อนใช้ยาพ่นจมูก แล้วพ่น 2 พ่น เข้ารูจมูกทั้งสองข้าง วันละครั้ง","ใช้ยาพ่นจมูก","before","spray","09:00",8,undefined],
] as const)("preserves the product inside the maneuver and the real medication after Then: %s", (text,activity,relation,unit,clock,total,options)=>{
  for(const w of views(text,options)){
    const med=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
    expect(med.map(a=>[a.amounts?.[0]?.quantity?.value,a.amounts?.[0]?.quantity?.unit])).toEqual([[2,unit]]);
    const wait=med[0].syntax?.instructionGraph?.actions?.find(f=>f.predicate.lemma==="wait");
    expect(wait?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({role:"duration",quantity:expect.objectContaining({value:5,unit:"min"})}),
      expect.objectContaining({role:"activity",text:activity,relation})
    ]));
    if(unit==="spray") { expect(med[0].targetCount).toBe(2); expect(med[0].target?.text).toBe("both nostrils"); }
    else expect(med[0].target).toBeUndefined();
    expect(nextDueDosesDetailed(w,query).map(e=>e.time.slice(11,16))).toEqual([clock,clock]);
    expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(total);
  }
});
it("does not convert unknown locative text into a complete unilateral dose", () => {
  for(const w of views("รอ 5 นาที ก่อนใช้ยาพ่นจมูก แล้วพ่น 2 พ่น เข้ารูจมูกแต่ละข้าง วันละครั้ง")) {
    const delivered=nextDueDosesDetailed(w,query).filter(e=>e.administration.amounts?.length);
    // An implementation that recognizes the actual bilateral wording may deliver it;
    // the unsafe interpretation loses its target and dispenses only half the quantity.
    for(const e of delivered) expect([e.administration.targetCount,e.administration.amounts?.[0]?.quantity?.value]).toEqual([2,2]);
    if(delivered.length) expect(calculateTotalUnits({...query,dosage:w}).totalUnits).toBe(8);
  }
});
it("does not execute a prohibited right-hand spray", () => {
  for(const w of views("Wait 5 minutes before using the nasal spray, then do not spray 2 sprays in each nostril daily"))
    expect(nextDueDosesDetailed(w,query).filter(e=>e.administration.amounts?.length)).toHaveLength(0);
});
it("does not make two daily administrations from a single capsule dose with unconjoined temporal qualifications", () => {
  for(const wire of views("Wait 5 minutes before using the nasal spray, then take 2 capsules at noon after breakfast")) {
    const events=nextDueDosesDetailed(wire,{...query,limit:4}).filter(e=>e.administration.amounts?.length);
    const days=events.map(e=>e.time.slice(0,10));
    expect(new Set(days).size).toBe(days.length);
    if(events.length) expect(calculateTotalUnits({...query,dosage:wire}).totalUnits).toBeLessThanOrEqual(4);
  }
});
