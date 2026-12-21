import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

function versions(text: string, options?: ParseOptions) {
  const result = parseSig(text, options);
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhirNext)]
    .map(input => importCanonicalCourse(JSON.parse(JSON.stringify(input))));
}

const counted = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 4 };

it.each(["Take 2 at the same times", "กิน 2 เวลาเดิม"])(
  "retains the scalar without inventing a previous clock or unit: %s", text => {
    for (const course of versions(text)) {
      const amount = course.stages[0].administrations[0].amounts?.[0]?.quantity;
      expect(amount?.value).toBe(2);
      expect(amount?.unit).toBeUndefined();
      expect(nextDueDoses(course, counted)).toEqual([]);
    }
  });

it.each([
  "Take 1 tablet at 08:00 and 20:00 for 3 days, then take about 2 at the same times. Take 3 mL at 09:00 and 21:00 for 4 days, then take 4 at the same times",
  "กิน 1 เม็ด เวลา 08:00 และ 20:00 3 วัน แล้วกินประมาณ 2 เวลาเดิม. กิน 3 มล เวลา 09:00 และ 21:00 4 วัน แล้วกิน 4 เวลาเดิม"
])("independent measured courses retain their own original units, clocks, and course boundaries: %s", text => {
  for (const course of versions(text)) {
    expect(course.stages.map(stage => stage.administrations.map(a => {
      const q = a.amounts?.[0]?.quantity;
      return [q?.value, q?.unit, q?.comparator, a.schedule?.recurrence?.clocks];
    }))).toEqual([
      [[1, "tab", undefined, ["08:00:00", "20:00:00"]], [3, "mL", undefined, ["09:00:00", "21:00:00"]]],
      [[2, "tab", "~", ["08:00:00", "20:00:00"]], [3, "mL", undefined, ["09:00:00", "21:00:00"]]],
      [[2, "tab", "~", ["08:00:00", "20:00:00"]], [4, "mL", undefined, ["09:00:00", "21:00:00"]]]
    ]);
  }
});

it.each(["2", "2 at the same times", "the same times"])(
  "does not reinterpret a registered named Object as a second measured dose: %s", name => {
    const text = "Take 1 tablet at 08:00 for 3 days, then take 2 at the same times";
    for (const course of versions(text, { instructionConceptMap: {
      [name]: { role: AdviceArgumentRole.Object, display: name, code: "clinic-object" }
    } })) {
      expect(course.stages.flatMap(stage => stage.administrations).some(a =>
        a.amounts?.some(amount => amount.quantity?.value === 2 && amount.quantity?.unit === "tab"))).toBe(false);
    }
  });

it("a negated numeral with a timing reference does not authorize an affirmative second dose", () => {
  for (const course of versions("Take 1 tablet at 08:00 for 3 days, then do not take 2 at the same time")) {
    expect(nextDueDoses(course, counted)).toEqual([
      "2026-12-01T08:00:00+00:00", "2026-12-02T08:00:00+00:00", "2026-12-03T08:00:00+00:00"
    ]);
  }
});
