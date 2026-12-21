import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const orderedAt = "2027-01-01T00:00:00Z";
const first = "Take 1 tablet at 08:00 in week 2 take 2 tablets at 20:00";
const other = "Take 3 tablets at 10:00 in week 3 take 4 tablets at 16:00";
const thaiFirst = "กิน 1 เม็ดเวลา 08:00 ในสัปดาห์ที่ 2 กิน 2 เม็ดเวลา 20:00";
const thaiOther = "กิน 3 เม็ดเวลา 10:00 ในสัปดาห์ที่ 3 กิน 4 เม็ดเวลา 16:00";

const views = (source: string) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)].map(x => JSON.parse(JSON.stringify(x)));
};

function hits(course: ReturnType<typeof importCanonicalCourse>, day: number) {
  const from = new Date(Date.parse(orderedAt) + day * 86_400_000).toISOString();
  const due = nextDueDosesDetailed(course, { orderedAt, from, timeZone: "UTC", limit: 4 });
  return due.filter(x => x.time.slice(0, 10) === from.slice(0, 10)).map(x =>
    [x.time.slice(11, 16), x.administration.amounts?.[0]?.quantity?.value]);
}

it.each([first + ". " + other, thaiFirst + ". " + thaiOther])(
  "keeps independently timed changes in different treatment weeks without needing a final period: %s", source => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(hits(course, 0)).toEqual([["08:00", 1], ["10:00", 3]]);
      expect(hits(course, 7)).toEqual([["10:00", 3], ["20:00", 2]]);
      expect(hits(course, 14)).toEqual([["16:00", 4], ["20:00", 2]]);
      expect(calculateTotalUnits({ dosage: input, orderedAt, from: orderedAt, timeZone: "UTC",
        durationValue: 21, durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 105, unit: "tab" });
    }
  });

it.each([first + ". Take 6 mg at 11:00.", "Take 6 mg at 11:00. " + first + "."])(
  "keeps the unrelated clocked medicine active before and after the numbered treatment change: %s", source => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(hits(course, 0)).toEqual([["08:00", 1], ["11:00", 6]]);
      expect(hits(course, 7)).toEqual([["11:00", 6], ["20:00", 2]]);
    }
  });
