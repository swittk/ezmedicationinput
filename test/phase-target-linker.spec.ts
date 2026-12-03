import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, EventTiming, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig
} from "../src/index";

describe("declared Thai Reduce target linker", () => {
  const query = {
    timeZone: "Asia/Bangkok", orderedAt: "2026-11-02T00:00:00+07:00",
    eventClock: { [EventTiming.Morning]: "08:00", [EventTiming.Evening]: "18:30" }
  };

  it.each([
    { source: "รับประทาน 1 เม็ด เช้าและเย็น 7 วัน แล้วลดมื้อเย็นเป็นครึ่งเม็ด 7 วัน",
      total: 24.5, times: ["08:00", "18:30"],
      second: [{ when: "EVE", amount: 0.5 }, { when: "MORN", amount: 1 }], fragment: "ลดมื้อ; เป็น." },
    { source: "รับประทาน 1 เม็ด เช้าและเย็น 7 วัน แล้วลดเป็นครึ่งเม็ดตอนเย็น 7 วัน",
      total: 17.5, times: ["18:30"],
      second: [{ when: "EVE", amount: 0.5 }], fragment: "ลดเป็น." }
  ])("preserves the selected target or whole-regimen replacement: $source", fixture => {
    const parsed = parseSig(fixture.source, { locale: "th" }), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const second = course.stages[1].administrations.map(member => ({
        when: member.schedule?.recurrence?.anchors?.[0],
        amount: member.amounts?.[0].quantity?.value
      })).sort((a, b) => (a.when ?? "").localeCompare(b.when ?? ""));
      expect(second).toEqual(fixture.second);
      const times = (day: string) => nextDueDoses(input, {
        ...query, from: day + "T00:00:00+07:00", limit: 8
      }).filter(at => at.startsWith(day)).map(at => at.slice(11, 16));
      expect(times("2026-11-02")).toEqual(["08:00", "18:30"]);
      expect(times("2026-11-09")).toEqual(fixture.times);
      expect(times("2026-11-16")).toEqual([]);
      expect(calculateTotalUnits({
        dosage: input, ...query, from: query.orderedAt, durationValue: 21, durationUnit: "d"
      })).toMatchObject({ totalUnits: fixture.total, unit: "tab" });
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain(fixture.fragment);
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("keeps a prohibited reduction out of executable phase changes", () => {
    const source = "รับประทาน 1 เม็ด เช้าและเย็น 7 วัน; ห้ามลดมื้อเย็นเป็นครึ่งเม็ด";
    const parsed = parseSig(source, { locale: "th" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(calculateTotalUnits({
        dosage: input, ...query, from: query.orderedAt, durationValue: 21, durationUnit: "d"
      })).toMatchObject({ totalUnits: 14, unit: "tab" });
      expect(nextDueDoses(input, { ...query, from: "2026-11-02T00:00:00+07:00", limit: 2 }))
        .toEqual(["2026-11-02T08:00:00+07:00", "2026-11-02T18:30:00+07:00"]);
      expect(nextDueDoses(input, { ...query, from: "2026-11-09T00:00:00+07:00", limit: 2 })).toEqual([]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
