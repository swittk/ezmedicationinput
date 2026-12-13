import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig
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
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/same times/i);
    }
  });

  it("does not promote the middle position into a successor with no time", () => {
    for (const input of views(first.trim())) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages[1].administrations[0].schedule?.recurrence?.anchors).toBeUndefined();
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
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
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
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

describe("measured Event positions across a sequence", () => {
  it.each([
    "Take 2 tablets every morning, then take 1 tablet every morning.",
    "Take 2 tablets in the morning then 1 tablet in the morning.",
    "รับประทาน 2 เม็ดทุกเช้า แล้วรับประทาน 1 เม็ดทุกเช้า"
  ])("retains a transition without assigning the successor to the same Event in %s", source => {
    for (const input of views(source)) {
      const { stages } = importCanonicalCourse(input);
      expect(stages.map(s => s.administrations.map(m =>
        [m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.anchors]))).toEqual([
        [[2, ["MORN"]]], [[1, ["MORN"]]]
      ]);
      expect(nextDueDoses(input, { ...query, limit: 2 }).map(t => t.slice(8, 16)))
        .toEqual(["01T09:45", "02T09:45"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
    }
  });

  it("checks every occupied position in a joined routine", () => {
    const source = "Take 1 tablet every morning then take 2 tablets every evening then take 3 tablets every morning.";
    for (const input of views(source)) {
      expect(importCanonicalCourse(input).stages.map(s =>
        s.administrations.map(a => a.amounts?.[0]?.quantity?.value))).toEqual([[1, 2], [3]]);
      expect(nextDueDoses(input, { ...query, limit: 3 }).map(t => t.slice(8, 16)))
        .toEqual(["01T09:45", "01T18:45", "02T09:45"]);
    }
  });

  it.each([
    [10, 1], [30, 2]
  ])("compares the displaced breakfast position with the next offset of %i minutes", (offset, phases) => {
    const source = "Take 1 tablet 30 minutes before breakfast then take 2 tablets " + offset + " minutes before breakfast.";
    for (const input of views(source)) {
      const { stages } = importCanonicalCourse(input);
      expect(stages).toHaveLength(phases);
      const offsets = [];
      for (const stage of stages) for (const administration of stage.administrations)
        offsets.push(administration.schedule?.recurrence?.offset);
      expect(offsets).toEqual([30, offset]);
    }
  });
});

it("applies each weekday list to its own clock and phase duration", () => {
  const source = "Take 1 tablet at 12:30 on Tuesday and Thursday for 1 week; " +
    "then take 2 tablets on Wednesday at 18:25 for 2 weeks.";
  const from = "2027-01-04T00:00:00Z";
  const options = { orderedAt: from, from, timeZone: "UTC", limit: 10 };
  for (const input of views(source)) {
    const stages = importCanonicalCourse(input).stages;
    expect(stages.map(s => s.administrations.map(m => {
      const r = m.schedule?.recurrence;
      return [m.amounts?.[0]?.quantity?.value, r?.dayOfWeek, r?.clocks, r?.courseLength?.value, r?.courseLength?.code ?? r?.courseLength?.unit];
    }))).toEqual([
      [[1, ["tue", "thu"], ["12:30:00"], 1, "wk"]],
      [[2, ["wed"], ["18:25:00"], 2, "wk"]]
    ]);
    expect(nextDueDoses(input, options).map(d => d.slice(0, 16))).toEqual([
      "2027-01-05T12:30", "2027-01-07T12:30", "2027-01-13T18:25", "2027-01-20T18:25"
    ]);
    expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 21, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 6, unit: "tab" });
  }
});
