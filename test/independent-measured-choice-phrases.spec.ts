import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  "Take 1 tablet at 08:00 or noon for two days then 2 tablets at 22:00 for three days. " +
    "Take 3 tablets at 09:00 or afternoon for two days then 4 tablets at 20:00 for three days.",
  "กิน 1 เม็ด เวลา 08:00 หรือ เที่ยง 2 วัน จากนั้น 2 เม็ด เวลา 22:00 3 วัน. " +
    "กิน 3 เม็ด เวลา 09:00 หรือ บ่าย 2 วัน จากนั้น 4 เม็ด เวลา 20:00 3 วัน."
])("keeps sentence-local timing choices and their own later measured phases: %s", source => {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 12 };
  for (const sourceForm of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const form = JSON.parse(JSON.stringify(sourceForm));
    const course = importCanonicalCourse(form);
    expect(course.stages.map(s => s.administrations.map(a => a.amounts?.[0]?.quantity?.value))).toEqual([[1, 1, 3, 3], [2, 4]]);
    const groups = course.stages[0].administrations.map(a => a.choice?.groupId);
    expect(groups[0]).toBeTruthy();
    expect(groups[1]).toBe(groups[0]);
    expect(groups[2]).toBeTruthy();
    expect(groups[3]).toBe(groups[2]);
    expect(groups[2]).not.toBe(groups[0]);
    expect(course.stages[1].administrations.map(a => a.choice)).toEqual([undefined, undefined]);
    expect(course.stages[1].administrations.map(a => a.schedule?.recurrence?.clocks)).toEqual([["22:00:00"], ["20:00:00"]]);
    expect(() => nextDueDoses(form, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
  }
});
