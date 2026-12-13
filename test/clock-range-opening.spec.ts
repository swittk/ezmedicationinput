import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";
import { recognizeCycles } from "../src/hpsg/rules/timing-rules";

it("keeps the finite cycle count when จำนวน touches the Thai period unit", () => {
  for (const gap of ["", " "]) {
    const source = "D1 ทุก 28 วัน" + gap + "จำนวน 3 รอบ";
    expect(recognizeCycles(source)).toMatchObject([{ sourceText: source, days: [1], periodDays: 28,
      cycles: 3, repeatCount: 3, events: [], error: "missing-or-unresolved-cycle-anchor" }]);
  }
  expect(recognizeCycles("D1 ทุก 28 วันจำนวน 0 รอบ")[0].error).toBe("invalid-cycle-size");
  expect(recognizeCycles("D1 ทุก 28 วัน")[0].error).toBe("unbounded-cycle-count");
  for (const count of ["for 3 cycles", "x3 cycles"]) {
    expect(recognizeCycles("D1 every 28 days " + count)[0].repeatCount).toBe(3);
  }
});

const origin = "2027-01-04T00:00:00Z";
const query = { from: origin, orderedAt: origin, timeZone: "UTC", limit: 2,
  durationValue: 2, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["at 8:00-10:00 pm", "20:00:00", "22:00:00"],
  ["from 8:00 to 10:00 pm", "20:00:00", "22:00:00"],
  ["between 8:00 and 10:00 pm", "20:00:00", "22:00:00"],
  ["at 12:15-1:00 am", "00:15:00", "01:00:00"],
  ["at 12:15-1:00 pm", "12:15:00", "13:00:00"],
  ["at 11:30-1:00 pm", "11:30:00", "13:00:00"],
  ["at 11:30-1:00 am", "23:30:00", "01:00:00"],
  ["at 8:00am-10:00pm", "08:00:00", "22:00:00"],
  ["at 8:00 am-10:00 pm", "08:00:00", "22:00:00"],
  ["at 13:00-2:00 pm", "13:00:00", "14:00:00"],
  ["at 08:00-10:00", "08:00:00", "10:00:00"]
] as const)("keeps a single bounded clock window in %s", (expression, start, end) => {
  const result = parseSig("Take 1 tablet " + expression);
  for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext,
    toFhirR5Dosages(result.fhir, result.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    const recurrence = members[0].schedule?.recurrence;
    expect(recurrence?.clockWindow).toEqual({ start, end, endInclusive: true });
    expect(recurrence?.clocks).toBeUndefined();
    expect(nextDueDoses(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("leaves two separately offered times as two daily positions", () => {
  const result = parseSig("Take 1 tablet at 08:00 and 10:00 pm");
  for (const dosage of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const recurrence = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
    expect(recurrence?.clocks).toEqual(["08:00:00", "22:00:00"]);
    expect(recurrence?.clockWindow).toBeUndefined();
    expect(nextDueDoses(dosage, query).map(time => time.slice(11, 16))).toEqual(["08:00", "22:00"]);
  }
});

it("shares the trailing evening marker only inside the Hold window", () => {
  const result = parseSig("Take 1 tablet at 8 am and 9 pm. Hold the dose 8:00 to 10:00 pm.");
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(input);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "21:00:00"]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("20:00–22:00");
  }
});
