import { expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirPeriodUnit, formatSig, nextDueDoses, nextDueDosesDetailed,
  projectCanonicalCourse, type CanonicalCourse
} from "../src";

const day = FhirPeriodUnit.Day;
const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { CV: "18:00" }, durationValue: 1, durationUnit: day, limit: 2 };

function views(clocks: string[], anchors: EventTiming[], offset?: number, frequencyMax?: number) {
  const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{
    kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], asNeeded: true,
    schedule: { recurrence: { frequency: 1, frequencyMax, period: 1, periodUnit: day, clocks, anchors, offset } }
  }] }] };
  const result = projectCanonicalCourse(course);
  return [course, structuredClone(result.fhir), structuredClone(result.fhirNext)];
}

it("describes all independent daily PRN positions without adding a once-daily count", () => {
  for (const offset of [undefined, 15]) {
    for (const input of views(["08:30:00"], [EventTiming["Before Dinner"]], offset)) {
      const long = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(long).toContain("daily");
      expect(long).toContain("before dinner");
      expect(long).toContain("8:30 am");
      expect(long).toContain("as needed");
      if (offset) expect(long).toContain("15 minutes");
      expect(long).not.toContain("once daily");
      const short = formatSig(input, "short", { locale: "en", realizationMode: "normalized" });
      expect(short).not.toContain("1x/d");
      for (const style of ["long", "short"] as const) {
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(th).not.toContain("วันละครั้ง");
        expect(th).toContain("ก่อนอาหารเย็น");
        expect(th).toContain("08:30");
        expect(th).toContain("เมื่อจำเป็น");
      }
      expect(nextDueDoses(input, query).map(t => t.slice(8, 16))).toEqual(["04T08:30", offset ? "04T17:45" : "04T18:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 2, quantityKind: "maximum" });
    }
  }
});

it("keeps a qualified meal and its single precise daily clock together", () => {
  for (const input of views(["18:30:00"], [EventTiming["Before Dinner"]])) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("once daily before dinner at 6:30 pm");
    expect(nextDueDoses(input, query).map(t => t.slice(8, 16))).toEqual(["04T18:30", "05T18:30"]);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
  }
});

it("keeps the evening PRN opportunity after an actual morning dose unless a daily maximum was specified", () => {
  const after = { ...query, from: "2027-01-04T10:00:00Z", priorDoseTimes: ["2027-01-04T09:00:00Z"], limit: 1 };
  for (const maximum of [undefined, 1]) {
    for (const input of views(["08:30:00"], [EventTiming["Before Dinner"]], 15, maximum)) {
      expect(nextDueDosesDetailed(input, after)[0].time.slice(8, 16)).toBe(maximum ? "05T08:30" : "04T17:45");
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(maximum ?? 2);
    }
  }
});
