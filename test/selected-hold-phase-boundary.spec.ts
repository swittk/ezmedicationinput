import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig,
  toFhirR5Dosages } from "../src";

it("closes the selected weekday hold before a separately measured daily phase", () => {
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", NOON: "12:00", HS: "22:00" }, limit: 12 };
  for (const [times, expected] of [
    ["at noon and at bedtime and in the morning", ["05T12:00", "05T22:00", "07T08:00", "07T12:00", "07T22:00"]],
    ["in the morning and at bedtime", ["05T22:00", "07T08:00", "07T22:00"]]
  ] as const) {
    const p = parseSig("Wash your hands. Take 1 tablet " + times + " on Tuesdays and Thursdays, " +
      "hold the morning dose on Tuesday, then take 2 tablets daily.", { locale: "en" });
    expect(p.meta.leftoverText).toBeFalsy();
    for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const dosage = JSON.parse(JSON.stringify(input));
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(2);
      const first = stages[0].administrations;
      expect(first).toHaveLength(2);
      const morning = first.find(row => row.schedule?.recurrence?.anchors?.[0] === "MORN");
      expect(morning?.excludedWeekdays).toEqual(["tue"]);
      const hold = morning?.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "hold");
      expect(hold?.args).toMatchObject([{ role: "object", text: "the morning dose" }, { role: "time", text: "Tuesday" }]);
      expect(first[0].syntax?.instructionGraph?.actions[0].predicate.lemma).toBe("wash");
      const week = nextDueDosesDetailed(dosage, query).filter(d => d.time < "2027-01-11");
      expect(week.map(d => d.time.slice(8, 16))).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: expected.length, unit: "tab" });

      // No duration was authored for the first stage. Evaluate the new
      // administration from its own start without inventing a transition.
      expect(stages[1].administrations).toHaveLength(1);
      const daily = stages[1].administrations[0];
      expect(daily.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(daily.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(daily.excludedWeekdays).toBeUndefined();
      expect(daily.syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
      const dailyWeek = nextDueDosesDetailed(daily, query).filter(d => d.time < "2027-01-11");
      expect(dailyWeek.map(d => d.time.slice(8, 10))).toEqual(["04", "05", "06", "07", "08", "09", "10"]);
      expect(calculateTotalUnits({ ...query, dosage: daily })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  }
}, 30000);

it.each(["", ","])("keeps the final weekday of the first phase with its own dose before '%s then'", marker => {
  const source = "Take 1 tablet in the morning and at bedtime on Sundays and Thursdays " +
    "hold the morning dose on Sunday" + marker + " then take 2 tablets daily.";
  const p = parseSig(source, { locale: "en" });
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "08:00", HS: "22:00" }, limit: 12 };
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(2);
    const first = stages[0].administrations;
    expect(first.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["HS"]]);
    expect(first.map(row => row.excludedWeekdays)).toEqual([["sun"], undefined]);
    expect(first[0].syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "hold")?.args)
      .toMatchObject([{ role: "object", text: "the morning dose" }, { role: "time", text: "Sunday" }]);
    const due = nextDueDosesDetailed(dosage, query).filter(row => row.time < "2027-01-11");
    expect(due.map(row => row.time.slice(8, 16))).toEqual(["07T08:00", "07T22:00", "10T22:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(3);
    expect(stages[1].administrations).toHaveLength(1);
    const daily = stages[1].administrations[0];
    expect(daily.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(daily.excludedWeekdays).toBeUndefined();
    expect(daily.syntax?.instructionGraph?.actions?.length ?? 0).toBe(0);
    expect(calculateTotalUnits({ ...query, dosage: daily }).totalUnits).toBe(14);
  }
}, 30000);

it("keeps the twice daily frequency on the new amount after a weekday-specific hold", () => {
  const source = "Take 1 tablet at bedtime and in the morning on Mondays and Fridays " +
    "hold the bedtime dose on Monday then take 2 tablets twice daily.";
  const p = parseSig(source, { locale: "en" });
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "07:15", HS: "22:00" }, limit: 12 };
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(2);
    expect(stages[0].administrations.map(row => row.excludedWeekdays)).toEqual([["mon"], undefined]);
    const due = nextDueDosesDetailed(dosage, query).filter(row => row.time < "2027-01-11");
    expect(due.map(row => row.time.slice(8, 16))).toEqual(["04T07:15", "08T07:15", "08T22:00"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(3);
    expect(stages[1].administrations).toHaveLength(1);
    const later = stages[1].administrations[0];
    expect(later.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(later.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day });
    expect(later.excludedWeekdays).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage: later }).totalUnits).toBe(28);
  }
}, 30000);

it.each([8, 12])("keeps the next every %i hours interval out of the held weekday schedule", hours => {
  const source = "Take 1 tablet every morning on Tuesdays and Thursdays hold the morning dose on Tuesday " +
    "then take 2 tablets every " + hours + " hours.";
  const p = parseSig(source, { locale: "en" });
  const from = "2027-01-04T00:00:00Z";
  const query = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
    eventClock: { MORN: "07:15" }, limit: 24 };
  expect(p.meta.leftoverText).toBeFalsy();
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(2);
    const due = nextDueDosesDetailed(dosage, query).filter(row => row.time < "2027-01-11");
    expect(due.map(row => row.time.slice(8, 16))).toEqual(["07T07:15"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    expect(stages[1].administrations).toHaveLength(1);
    const later = stages[1].administrations[0];
    expect(later.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(later.schedule?.recurrence).toMatchObject({ period: hours, periodUnit: FhirPeriodUnit.Hour });
    expect(later.excludedWeekdays).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage: later }).totalUnits).toBe(hours === 8 ? 42 : 28);
  }
}, 30000);
