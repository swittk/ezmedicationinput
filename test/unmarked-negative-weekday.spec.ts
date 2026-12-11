import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";
import { FhirPeriodUnit } from "../src/types";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day
};

it.each([
  ["ห้ามกิน 1 เม็ด วันศุกร์ กิน 2 เม็ดทุกวัน", 14],
  ["ห้ามกิน 2 เม็ดวันศุกร์กิน 2 เม็ดทุกวัน", 12],
  ["อย่ากิน วันศุกร์ กิน 2 เม็ดทุกวัน", 12],
  ["ห้ามรับประทาน 2 เม็ด วันศุกร์ กิน 2 เม็ดทุกวัน", 12],
  ["ห้ามใช้ 1 หยดวันศุกร์ กิน 2 เม็ดทุกวัน", 14],
  ["Do not take 1 tablet on Friday take 2 tablets daily.", 14],
  ["Do not take 2 tablets on Friday take 2 tablets daily.", 12]
] as const)("keeps an unpunctuated prohibition separate from the prescribed dose in %s", (source, total) => {
  const parsed = parseSig(source);
  const dates = ["04", "05", "06", "07", "08", "09", "10"].filter(day => total === 14 || day !== "08");
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const course = importCanonicalCourse(dosage);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: total, unit: "tab" });
    const due = nextDueDoses(dosage, { ...week, limit: dates.length });
    expect(due.map(date => date.slice(8, 10))).toEqual(dates);
    if (total === 14) {
      const actions = members[0].syntax?.instructionGraph?.actions;
      expect(actions).toContainEqual(expect.objectContaining({ polarity: "negate" }));
    }
  }
});
