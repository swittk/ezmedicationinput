import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { MORN: "08:00", EVE: "18:00" } };
const dissolve = "Dissolve 1 tablet in water, then drink ";
const mix = "Mix 1 packet with water and drink ";

function views(source: string) {
  const r = parseSig(source);
  expect(r.meta.leftoverText).toBeFalsy();
  return [r.meta.canonical.course!, r.fhir, r.fhirNext, toFhirR5Dosages(r.fhir, r.course)]
    .map(v => JSON.parse(JSON.stringify(v)));
}

it.each([mix, dissolve])("keeps a coordinated weekday list on the single timed consumer after %s", lead => {
  for (const dosage of views(lead + "on Monday and Thursday evenings.")) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: ["EVE"], dayOfWeek: ["mon", "thu"] });
    expect(rows[0].syntax!.instructionGraph!.primaryOwnership).toMatchObject({
      dose: { actionIndex: 0 }, administrationActionIndex: 1
    });
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(2);
    expect(nextDueDoses(dosage, { ...week, limit: 2 })).toEqual([
      "2027-01-04T18:00:00+00:00", "2027-01-07T18:00:00+00:00"
    ]);
  }
});

it.each([mix, dissolve])("keeps each named weekday with its own daypart after %s", lead => {
  const source = lead + "on Monday mornings and Friday evenings.";
  for (const dosage of views(source)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(a => a.schedule?.recurrence?.dayOfWeek)).toEqual([["mon"], ["fri"]]);
    expect(rows.map(a => a.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"]]);
    for (const [i, row] of rows.entries()) {
      const times = row.syntax!.instructionGraph!.actions[1].args.filter(a => a.role === "time");
      expect(times).toHaveLength(1);
      expect(times[0].text).toBe(i ? "Friday evenings" : "Monday mornings");
      expect(source.slice(times[0].span!.start, times[0].span!.end)).toBe(times[0].text);
    }
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(2);
    expect(nextDueDoses(dosage, { ...week, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-08T18:00:00+00:00"
    ]);
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase();
      for (const time of locale === "en" ? ["in the morning", "in the evening"] : ["ตอนเช้า", "ตอนเย็น"])
        expect(label.split(time)).toHaveLength(2);
    }
  }
});

it.each(["on Monday and Friday mornings", "in the morning on Monday and Friday"])(
  "excludes only the selected morning after a prepared conjunction %s", timing => {
    for (const dosage of views(mix + timing + ", hold the morning dose on Friday.")) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].excludedWeekdays).toEqual(["fri"]);
      expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 1, unit: "packet" });
      expect(nextDueDoses(dosage, { ...week, limit: 2 })).toEqual([
        "2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00"
      ]);
    }
  });
