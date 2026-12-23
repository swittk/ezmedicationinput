import { describe, expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

describe("registered independent sequence of locally complete terms",()=>{
  it.each([
    "Take 3 tablets at 06:00; take 1 tablet at 08:00 or 22:00; take 2 tablets at 12:00 or 18:00.",
    "รับประทาน 3 เม็ด เวลา 06:00; รับประทาน 1 เม็ด เวลา 08:00 หรือ 22:00; รับประทาน 2 เม็ด เวลา 12:00 หรือ 18:00."
  ])("preserves independent local alternatives and their own measures: %s",text=>{
    const p=parseSig(text);
    for(const input of [p.meta.canonical.course!,p.fhir,p.fhirNext]){
      const members=importCanonicalCourse(input).stages.flatMap(s=>s.administrations);
      expect(members.map(m=>[m.amounts[0]?.quantity?.value,m.schedule?.recurrence?.clocks])).toEqual([
        [3,["06:00:00"]],[1,["08:00:00"]],[1,["22:00:00"]],[2,["12:00:00"]],[2,["18:00:00"]]]);
      expect(members[0].choice).toBeUndefined();
      const choices=members.slice(1).map(m=>m.choice!);
      expect(choices[0].groupId).toBe(choices[1].groupId);
      expect(choices[2].groupId).toBe(choices[3].groupId);
      expect(choices[0].groupId).not.toBe(choices[2].groupId);
      for(const left of [0,1])for(const right of [2,3]){
        const l=choices[left],r=choices[right];
        const q={orderedAt:"2027-01-01T00:00:00Z",from:"2027-01-01T00:00:00Z",timeZone:"UTC",
          alternativeChoices:{[l.groupId]:l.branchId,[r.groupId]:r.branchId}};
        const times=["06:00",left?"22:00":"08:00",right===2?"12:00":"18:00"].sort();
        expect(nextDueDoses(input,{...q,limit:3})).toEqual(times.map(t=>"2027-01-01T"+t+":00+00:00"));
        expect(calculateTotalUnits({dosage:input,...q,durationValue:1,durationUnit:"d"})).toMatchObject({totalUnits:6,unit:"tab"});
      }
    }
  });
});
