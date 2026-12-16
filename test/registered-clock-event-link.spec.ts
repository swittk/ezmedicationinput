import { expect, it } from "vitest";
import {
  FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day };

function views(input: string, locale: string) {
  const parsed = parseSig(input, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]
    .map(value => JSON.parse(JSON.stringify(value)));
}

it.each([
  ["en", "Take 1 tablet once daily at 08:00 or 20:00"],
  ["th", "กิน 1 เม็ด วันละ 1 ครั้ง เวลา 08:00 หรือ 20:00"]
])("requires choosing one clock, not taking both (%s)", (locale, input) => {
  for (const dosage of views(input, locale)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
    expect(rows.map(row => row.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["20:00:00"]]);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    expect(() => nextDueDosesDetailed(dosage, query))
      .toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const row of rows) {
      const choice = row.choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(dosage, options).map(item => item.time.slice(11, 16)))
        .toEqual(Array(2).fill(row.schedule?.recurrence?.clocks?.[0].slice(0, 5)));
    }
  }
});

it.each([4, 8, 16, 32])("preserves each of %i authored clocks in one complete choice", count => {
  const times: string[] = [];
  for (let i = 0; i < count; i++) {
    const hour = String(6 + Math.floor(i / 4)).padStart(2, "0");
    const minute = String(i % 4 * 15).padStart(2, "0");
    times.push(hour + ":" + minute);
  }
  for (const dosage of views("Take 1 tablet once daily at " + times.join(" or ") + ".", "en")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.schedule?.recurrence?.clocks?.[0].slice(0, 5))).toEqual(times);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(times.map(() => 1));
    expect(new Set(rows.map(row => row.choice?.groupId)).size).toBe(1);
    expect(new Set(rows.map(row => row.choice?.branchId)).size).toBe(count);
    expect(() => nextDueDosesDetailed(dosage, query))
      .toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const index of [0, count - 1]) {
      const selected = rows[index].choice!;
      const options = { ...query, alternativeChoices: { [selected.groupId]: selected.branchId } };
      expect(nextDueDosesDetailed(dosage, options).map(item => item.time.slice(11, 16)))
        .toEqual([times[index], times[index]]);
    }
  }
});
