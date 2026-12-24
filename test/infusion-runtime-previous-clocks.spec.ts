import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const first = "Infuse 60 mL at 09:00 and 17:00 daily for 3 days";
const second = "infuse 40 mL over 30 minutes at the same times for 2 days";
const from = "2026-01-01T00:00:00Z";
const options = { orderedAt: from, from, timeZone: "UTC", durationValue: 6, durationUnit: FhirPeriodUnit.Day, limit: 20 };
function views(input: string) {
  const parsed = parseSig(input);
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)].map(w => JSON.parse(JSON.stringify(w)));
}
it.each([[first, ["09:00:00", "17:00:00"], 520], [first.replace(" and 17:00", ""), ["09:00:00"], 260]] as const)(
  "inherits just the clock positions; each infusion keeps its own volume, runtime and course: %s", (prior, clocks, total) => {
    for (const dosage of views(prior + ", then " + second)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(2);
      const rows = stages.map(s => s.administrations[0]);
      expect(rows[0].amounts?.[0]?.quantity?.value).toBe(60);
      expect(rows[1].amounts?.[0]).toMatchObject({ quantity: { value: 40, unit: "mL" },
        rateRatio: { numerator: { value: 40, unit: "mL" }, denominator: { value: 30, unit: "min" } } });
      expect(rows[1].schedule?.recurrence).toMatchObject({ clocks, occurrenceDuration: 30, occurrenceDurationUnit: "min", courseLength: { value: 2 } });
      const course = rows[1].schedule?.recurrence?.courseLength;
      expect(course?.code ?? course?.unit).toBe("d");
      expect(nextDueDosesDetailed(dosage, options).map(d => d.administration.amounts?.[0]?.quantity?.value))
        .toEqual([1, 2, 3, 4, 5].flatMap(day => clocks.map(() => day <= 3 ? 60 : 40)));
      expect(calculateTotalUnits({ dosage, ...options }).totalUnits).toBe(total);
    }
  });
it("does not invent a clock for an infusion whose only time refers to an absent predecessor", () => {
  for (const dosage of views(second)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.amounts?.[0]?.rateRatio?.denominator).toMatchObject({ value: 30, unit: "min" });
    expect(row.schedule?.recurrence?.clocks).toBeUndefined();
    expect(() => calculateTotalUnits({ ...options, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});
it("does not turn a separately denied infusion into an extra 40 mL", () => {
  for (const dosage of views(first + ", then do not " + second))
    expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(360);
});
it("an explicitly changed clock outranks the original infusion clocks without copying their frequency", () => {
  for (const dosage of views(first + ", then " + second.replace("at the same times", "at 07:30"))) {
    const later = importCanonicalCourse(dosage).stages[1].administrations[0];
    expect(later.schedule?.recurrence?.clocks).toEqual(["07:30:00"]);
    expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(440);
  }
});

const timedFirst = "Infuse 60 mL over 1 hour at 09:00 and 17:00 daily for 3 days";
const nextDay = "infuse 40 mL over 30 minutes the next day at the same times";
it.each([timedFirst, first])("inherits both clocks for one next day, not one infusion: %s", prior => {
  for (const dosage of views(prior + ", then " + nextDay)) {
    const rows = importCanonicalCourse(dosage).stages.map(s => s.administrations[0]);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts?.[0]?.quantity?.value).toBe(60);
    expect(rows[1].schedule?.recurrence).toMatchObject({ clocks: ["09:00:00","17:00:00"],
      courseLength: { value: 1 }, occurrenceDuration: 30, occurrenceDurationUnit: "min" });
    expect(rows[1].schedule?.recurrence?.count).toBeUndefined();
    expect(nextDueDosesDetailed(dosage, options).slice(-2).map(d => [d.time.slice(0,16),d.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["2026-01-04T09:00",40],["2026-01-04T17:00",40]]);
    expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(440);
  }
});

it("keeps the earlier infusion active without guessing any next-day clock or cutover", () => {
  const source=timedFirst.replace(" for 3 days", "") + ", then " + nextDay;
  function check(w:ReturnType<typeof views>[number]){
    const stages=importCanonicalCourse(w).stages;
    expect(stages.map(s=>s.administrations.map(a=>a.amounts?.[0]?.quantity?.value))).toEqual([[60],[40]]);
    expect(stages[0].administrations[0].schedule?.recurrence).toMatchObject({clocks:["09:00:00","17:00:00"],occurrenceDuration:1});
    const next=stages[1].administrations[0];
    expect(next.schedule?.recurrence?.clocks).toBeUndefined();
    expect(next.amounts?.[0]?.rateRatio?.denominator).toMatchObject({value:30,unit:"min"});
    const visits=nextDueDosesDetailed(w,{...options,limit:12});
    expect(visits.map(d=>[d.time.slice(0,16),d.administration.amounts?.[0]?.quantity?.value])).toEqual(
       [1,2,3,4,5,6].flatMap(n=>["09:00","17:00"].map(t=>["2026-01-0"+n+"T"+t,60])));
    expect(calculateTotalUnits({...options,dosage:w})).toMatchObject({totalUnits:720,quantityKind:"scheduled"});
  }
  for(const raw of views(source)){
    check(raw);
    for(const locale of ["en","th"]){
      const text=formatSig(raw,"long",{locale,realizationMode:"normalized"});
      const p=parseSig(text,{locale});
      for(const reopened of [p.meta.canonical!.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])check(reopened);
    }
  }
});

it.each(["the next day at 07:30", "at 07:30 the next day."])(
  "retains a separately stated next-day clock without inheriting the earlier infusion clocks: %s", localTime => {
    for (const dosage of views(timedFirst + ", then infuse 40 mL over 30 minutes " + localTime)) {
      const rows = importCanonicalCourse(dosage).stages.map(s => s.administrations[0]);
      expect(rows).toHaveLength(2);
      expect(rows[0].schedule?.recurrence).toMatchObject({ clocks: ["09:00:00", "17:00:00"], occurrenceDuration: 1, occurrenceDurationUnit: "h" });
      expect(rows[1].amounts?.[0]).toMatchObject({ quantity: { value: 40, unit: "mL" },
        rateRatio: { numerator: { value: 40, unit: "mL" }, denominator: { value: 30, unit: "min" } } });
      expect(rows[1].schedule?.recurrence).toMatchObject({ clocks: ["07:30:00"], occurrenceDuration: 30 });
      // The author named the one following day, not a separate count cap.
      const time=rows[1].schedule?.recurrence;
      expect(time?.count===1 || !!(time?.courseLength?.value===1&&
        (time.courseLength.code??time.courseLength.unit)==="d")).toBe(true);
      const due = nextDueDosesDetailed(dosage, options);
      expect(due.map(d => d.administration.amounts?.[0]?.quantity?.value)).toEqual([60,60,60,60,60,60,40]);
      expect(due[6].time.slice(0,16)).toBe("2026-01-04T07:30");
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(400);
    }
  });

it("does not use a next-day Clock to turn a signed second infusion into an administration", () => {
  for (const dosage of views(timedFirst + ", then do not infuse 40 mL over 30 minutes the next day at 07:30")) {
    expect(nextDueDosesDetailed(dosage, options).map(d => d.administration.amounts?.[0]?.quantity?.value))
      .toEqual([60,60,60,60,60,60]);
    expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(360);
  }
});


it.each([
  ["the next day at the same times",440,["09:00:00","17:00:00"]],
  ["the next day at 07:30",400,["07:30:00"]]
] as const)("retains every actual infusion duration and dated position on reopening: %s",(ending,total,secondClocks)=>{
 const text=timedFirst+", then infuse 40 mL over 30 minutes "+ending;
 const check=(w:ReturnType<typeof views>[number])=>{
   const rows=importCanonicalCourse(w).stages.map(s=>s.administrations[0]);
   expect(rows.map(a=>[a.amounts?.[0]?.quantity?.value,a.schedule?.recurrence?.occurrenceDuration,
      a.schedule?.recurrence?.occurrenceDurationUnit,a.schedule?.recurrence?.clocks])).toEqual([
       [60,1,"h",["09:00:00","17:00:00"]],[40,30,"min",secondClocks]]);
   expect(calculateTotalUnits({...options,dosage:w}).totalUnits).toBe(total);
 };
 for(const w of views(text)){check(w);for(const locale of ["en","th"]){
   const p=parseSig(formatSig(w,"long",{locale,realizationMode:"normalized"}),{locale});
   for(const reopened of [p.meta.canonical!.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)])check(reopened);
 }}
});
