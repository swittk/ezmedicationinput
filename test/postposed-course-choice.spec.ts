import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 28, durationUnit: FhirPeriodUnit.Day, limit: 12 };

it.each([
  ["Take 2 tablets at 16:30 on Monday or at 09:00 on Tuesday and take 1 tablet on Thursday for 2 weeks", [10, 10]],
  ["Take 1 tablet on Monday or on Tuesday and take 2 tablets on Thursday for 2 weeks.", [8, 8]],
  ["Take 1 tablet on Monday or on Tuesday and take 1 tablet on Thursday for 2 weeks.", [6, 6]],
  ["Take 1 tablet on Monday or take 2 tablets on Tuesday and take 2 tablets at 19:00 on Friday for 2 weeks.", [8, 12]],
  ["กิน 1 เม็ด เวลา 08:00 วันจันทร์ หรือ เวลา 09:00 วันอังคาร และกิน 2 เม็ด วันพฤหัสบดี เป็นเวลา 2 สัปดาห์", [8, 8]],
  ["กิน 1 เม็ด วันจันทร์ หรือ วันอังคาร และกิน 1 เม็ด วันศุกร์ เป็นเวลา 2 สัปดาห์", [6, 6]]
] as const)("keeps the new command's duration outside the earlier choice in %s", (source, totals) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const course = importCanonicalCourse(dosage);
    expect(course.instruction).toBe(source);
    expect(course.stages.map(s => s.administrations.length)).toEqual([3]);
    const rows = course.stages[0].administrations;
    expect(rows.map(r => r.schedule?.recurrence?.courseLength?.value)).toEqual([undefined, undefined, 2]);
    expect(rows[2].choice).toBeUndefined();
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(
      expect.objectContaining({ code: "alternative-choice-required" }));
    for (let i = 0; i < 2; i++) {
      const choice = rows[i].choice!;
      const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      const days = nextDueDoses(dosage, selected).filter(d => d < "2027-02-01").map(d => d.slice(8, 10));
      expect(days).toHaveLength(6);
      expect(days.slice(-2)).toEqual(i ? ["19", "26"] : ["18", "25"]);
      expect(calculateTotalUnits({ ...selected, dosage }).totalUnits).toBe(totals[i]);
    }
  }
});

it("retains every timed branch when a new measured command selects a course", () => {
  const source = "Take 1 tablet at 08:00 on Monday or at 09:00 on Tuesday or at 10:00 on Wednesday " +
    "and take 2 tablets on Friday for 2 weeks.";
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const dosage of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(r => r.schedule?.recurrence?.courseLength?.value)).toEqual([undefined, undefined, undefined, 2]);
    expect(rows[3].choice).toBeUndefined();
    const choices = rows.slice(0, 3).map(r => r.choice!);
    expect(new Set(choices.map(c => c.groupId)).size).toBe(1);
    expect(new Set(choices.map(c => c.branchId)).size).toBe(3);
    for (let i = 0; i < choices.length; i++) {
      const c = choices[i];
      const selected = { ...query, alternativeChoices: { [c.groupId]: c.branchId } };
      const times = nextDueDoses(dosage, selected).filter(d => d < "2027-02-01");
      expect(times.map(t => t.slice(8, 10))).toEqual([
        ["04", "08", "11", "15", "18", "25"], ["05", "08", "12", "15", "19", "26"],
        ["06", "08", "13", "15", "20", "27"]
      ][i]);
      expect(times[0].slice(11, 16)).toBe(["08:00", "09:00", "10:00"][i]);
      expect(calculateTotalUnits({ ...selected, dosage }).totalUnits).toBe(8);
    }
  }
});

it.each([
  ["Take 1 tablet on Monday or on Tuesday or take 2 tablets on Thursday for 2 weeks.", [1, 1, 2]],
  ["Take 1 tablet on Monday or on Tuesday and 2 tablets on Thursday for 2 weeks.", [1, 1, 2]],
  ["Take 1 tablet on Monday and take 2 tablets on Tuesday and take 2 tablets on Thursday for 2 weeks.", [1, 2, 2]]
] as const)("preserves the selected scope of a final shared-or-local duration in %s",(source,amounts)=>{
  const original=parseSig(source).meta.canonical.course!;
  const signature=(v:Parameters<typeof importCanonicalCourse>[0])=>importCanonicalCourse(v).stages.flatMap(s=>s.administrations).map(m=>({
    amount:m.amounts?.[0]?.quantity?.value,day:m.schedule?.recurrence?.dayOfWeek,course:m.schedule?.recurrence?.courseLength?.value
  }));
  const selected=signature(original);
  expect(selected.map(m=>m.amount)).toEqual(amounts);
  expect(selected.map(m=>m.day)).toEqual([["mon"],["tue"],["thu"]]);
  // A trailing duration can legitimately describe the last new prescription
  // instead of every preceding independently worded command. The chosen
  // reading, not a mandatory replication policy, must survive transport.
  expect([[2,2,2],[undefined,undefined,2]]).toContainEqual(selected.map(m=>m.course));
  function wires(text:string,locale:string){const p=parseSig(text,{locale});return [p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(v=>JSON.parse(JSON.stringify(v)) as typeof v);}
  for(const w of wires(source,"en")){
    expect(signature(w)).toEqual(selected);
    for(const locale of ["en","th"])for(const d of wires(formatSig(w,"long",{locale,realizationMode:"normalized"}),locale))expect(signature(d)).toEqual(selected);
  }
});
