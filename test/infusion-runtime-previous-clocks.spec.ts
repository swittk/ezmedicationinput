import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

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

it("refuses to infer a day or clocks when the earlier infusion has no authored end", () => {
  for (const dosage of views(timedFirst.replace(" for 3 days", "") + ", then " + nextDay))
    expect(() => calculateTotalUnits({ ...options, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
});

it.each(["the next day at 07:30", "at 07:30 the next day."])(
  "retains a separately stated next-day clock without inheriting the earlier infusion clocks: %s", localTime => {
    for (const dosage of views(timedFirst + ", then infuse 40 mL over 30 minutes " + localTime)) {
      const rows = importCanonicalCourse(dosage).stages.map(s => s.administrations[0]);
      expect(rows).toHaveLength(2);
      expect(rows[0].schedule?.recurrence).toMatchObject({ clocks: ["09:00:00", "17:00:00"], occurrenceDuration: 1, occurrenceDurationUnit: "h" });
      expect(rows[1].amounts?.[0]).toMatchObject({ quantity: { value: 40, unit: "mL" },
        rateRatio: { numerator: { value: 40, unit: "mL" }, denominator: { value: 30, unit: "min" } } });
      expect(rows[1].schedule?.recurrence).toMatchObject({ clocks: ["07:30:00"], count: 1, occurrenceDuration: 30 });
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
