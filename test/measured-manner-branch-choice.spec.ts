import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src";
const week = { timeZone:"UTC", orderedAt:"2027-01-04", from:"2027-01-04", durationValue:7, durationUnit:"d" as const, limit:3,
  frequencyDefaults:{byFrequency:{"freq:1/d":["08:30"]}} };
const port:ParseOptions = {siteCodeMap:{"left nasal port":{coding:{system:"urn:locative-matrix",code:"port",display:"left nasal port"}}}};
it.each([
  ["Spray 1 spray into both nostrils gently daily or take 2 capsules at noon","spray",14,undefined],
  ["Spray 1 mL into both nostrils gently daily or take 2 capsules at noon.","mL",7,undefined],
  ["Spray 1 spray into left nasal port gently daily or take 2 capsules at noon","spray",7,port],
  ["พ่น 1 พ่น เข้ารูจมูกทั้งสองข้าง เบาๆ วันละครั้ง หรือกิน 2 แคปซูล เวลา 12:00","spray",14,undefined],
] as const)("requires an explicit selection and then uses only the original Amount, Site, and schedule: %s", (source,unit,total,options) => {
  const p=parseSig(source,options);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)]) {
    const w=JSON.parse(JSON.stringify(view)) as typeof view;
    const rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.map(a=>[a.amounts?.[0]?.quantity?.value,a.amounts?.[0]?.quantity?.unit])).toEqual([[1,unit],[2,"cap"]]);
    const [spray,capsule]=rows;
    expect(spray.target?.text).toBe(options ? "left nasal port" : "both nostrils");
    if (options) expect(spray.target?.coding?.[0].code).toBe("port");
    expect(capsule.target).toBeUndefined();
    expect(spray.choice!.groupId).toBe(capsule.choice!.groupId);
    expect(spray.choice!.branchId).not.toBe(capsule.choice!.branchId);
    expect(()=>nextDueDosesDetailed(w,week)).toThrow(expect.objectContaining({code:"alternative-choice-required"}));
    expect(()=>calculateTotalUnits({...week,dosage:w})).toThrow(expect.objectContaining({code:"alternative-choice-required"}));
    for (const [row,clock,supply] of [[spray,"08:30",total],[capsule,"12:00",14]] as const) {
      const selected={...week,alternativeChoices:{[row.choice!.groupId]:row.choice!.branchId}};
      const visits=nextDueDosesDetailed(w,selected);
      expect(visits.map(x=>[x.time.slice(11,16),x.administration.amounts?.[0]?.quantity?.unit]))
        .toEqual(Array(3).fill([clock,row.amounts![0].quantity.unit]));
      expect(calculateTotalUnits({...selected,dosage:w}).totalUnits).toBe(supply);
    }
  }
});
