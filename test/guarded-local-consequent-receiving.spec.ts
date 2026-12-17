import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig } from "../src";

it.each([
  ["en" as const, "Take 5 mL at 08:00 and 21:00 if dizzy 2 mL every 6 hours no more than 2 times", "dizziness"],
  ["th" as const, "กิน 5 มล เวลา 08:00 และ 21:00 น. ถ้าเวียนศีรษะครั้งละ 2 มล ทุก 6 ชั่วโมง ไม่เกิน 2 ครั้ง", "เวียนศีรษะ"],
  ["th" as const, "กิน 5 มล เวลา 08:00 และ 21:00 น. ถ้าปวดครั้งละ 2 มล ทุก 6 ชั่วโมง ไม่เกิน 2 ครั้ง", "ปวด"]
])("keeps an independently timed dose and its neighboring guarded Amount in %s: %s", (locale, sig, reason) => {
  const result = parseSig(sig, { locale });
  expect(result.meta.leftoverText).toBeFalsy();
  expect(result.fhir[1].asNeededFor?.[0].text).toBe(reason);
  for (const format of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(format));
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(dose => dose.amounts?.[0].quantity)).toEqual([
      expect.objectContaining({ value: 5, unit: "mL" }), expect.objectContaining({ value: 2, unit: "mL" })
    ]);
    expect(members[0].asNeeded).not.toBe(true);
    expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(members[0].schedule?.recurrence?.countMax).toBeUndefined();
    expect(members[1].asNeeded).toBe(true);
    expect(members[1].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h", countMax: 2 });
    expect(members[1].schedule?.recurrence?.clocks).toBeUndefined();
    const due = nextDueDosesDetailed(input, {
      from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 6
    });
    expect(due.filter(item => item.asNeeded).map(item => item.time.slice(11, 16))).toEqual(["00:00", "06:00"]);
    expect(due.filter(item => !item.asNeeded).map(item => item.time.slice(11, 16))).toEqual(
      ["08:00", "21:00", "08:00", "21:00"]);
  }
});
