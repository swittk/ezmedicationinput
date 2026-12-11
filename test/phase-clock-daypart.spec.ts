import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, formatSig, importCanonicalCourse, nextDueDoses, parseSig
} from "../src/index";

const start = "2026-11-01T00:00:00Z";
const query = {
  orderedAt: start, from: start, timeZone: "UTC",
  eventClock: { [EventTiming.Morning]: "09:45", [EventTiming.Evening]: "18:45", [EventTiming.Noon]: "12:00" }
};
function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("local Time positions and a successor's own timing", () => {
  const first = "Take 1 tablet at 07:00, noon and 19:00 for 2 days; then 2 tablets ";
  it.each([
    ["at the same times", ["07:00", "12:00", "19:00"], 18],
    ["at 22:00", ["22:00"], 10],
    ["in the morning", ["09:45"], 10]
  ] as const)("restricts each position to its selected course before resolving %s", (tail, hours, totalUnits) => {
    for (const input of views(first + tail)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[1].administrations[0].schedule?.recurrence?.courseLength).toBeUndefined();
      const times = nextDueDoses(input, { ...query, limit: 10 });
      expect(times.filter(t => t.startsWith("2026-11-02")).map(t => t.slice(11, 16)))
        .toEqual(["07:00", "12:00", "19:00"]);
      expect(times.filter(t => t.startsWith("2026-11-03")).map(t => t.slice(11, 16))).toEqual(hours);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 4, durationUnit: "d" }))
        .toMatchObject({ totalUnits, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/same times/i);
    }
  });

  it("does not promote the middle position into a successor with no time", () => {
    for (const input of views(first.trim())) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[1].administrations[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 4, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
});

describe("ordered clocks and dayparts", () => {
  it.each([
    ["Take 1 tablet at 17:59, then 2 tablets in the evening", "17:59", "18:45"],
    ["รับประทาน 1 เม็ด เวลา 08:00 แล้ว 2 เม็ดตอนเย็น", "08:00", "18:45"],
    ["Take 1 tablet in the morning, then take 2 tablets at 13:00", "09:45", "13:00"]
  ])("retains the selected daypart under the caller's clock for %s", (source, early, late) => {
    for (const input of views(source)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toHaveLength(2);
      expect(nextDueDoses(input, { ...query, limit: 4 }).map(time => time.slice(8, 16)))
        .toEqual(["01T" + early, "01T" + late, "02T" + early, "02T" + late]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
    }
  });

  it.each([
    "at 18:00, then 2 tablets in the evening",
    "at 08:00 and 21:00, then 2 tablets in the evening",
    "at 08:00, then 2 tablets in the evening for 2 days",
    "at 08:00, then 2 tablets in the evening as needed",
    "at 08:00, then 2 tablets in the evening tomorrow",
    "in the morning, then take 2 tablets at 11:59"
  ])("preserves sequence where a single ordinary day is unproved for %s", tail => {
    for (const input of views("Take 1 tablet " + tail))
      expect(importCanonicalCourse(input).stages).toHaveLength(2);
  });
});
