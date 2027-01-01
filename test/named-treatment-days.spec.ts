import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, nextDueDoses, parseSig } from "../src";

const from = "2026-03-02T08:00:00+07:00";
const query = { orderedAt: from, from, timeZone: "Asia/Bangkok" } as const;
const views = (source: string) => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
};
const label = (input: Parameters<typeof formatSig>[0], locale: "en" | "th") =>
  formatSig(input, "long", { locale, realizationMode: "normalized" });

describe("doses on named treatment days", () => {
  it.each([
    "Take 2 tablets on day 1, then 1 tablet daily on days 2-5",
    "Take 2 tablets on the first day then 1 tablet daily for 4 days",
    "2 tabs PO day 1, then 1 tab PO daily days 2-5",
    "2 tabs PO day 1, then 1 tab PO daily days 2 to 5"
  ])("gives each amount on its own days: %s", source => {
    for (const input of views(source)) {
      expect(label(input, "en")).toBe("Take 2 tablets orally once daily for 1 day. Then take 1 tablet orally once daily for 4 days.");
      expect(label(input, "th")).toBe("รับประทานครั้งละ 2 เม็ด วันละครั้ง เป็นเวลา 1 วัน. จากนั้นรับประทานครั้งละ 1 เม็ด วันละครั้ง เป็นเวลา 4 วัน.");
      expect(nextDueDoses(input, { ...query, limit: 10 }).map(at => at.slice(0, 10)))
        .toEqual(["2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05", "2026-03-06"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 10, durationUnit: "d" }).totalUnits).toBe(6);
    }
  });

  it("keeps every step of a taper written with day ranges", () => {
    for (const input of views("40 mg PO daily days 1-3, 20 mg PO daily days 4-6")) {
      expect(nextDueDoses(input, { ...query, limit: 10 })).toHaveLength(6);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 10, durationUnit: "d" }).totalUnits).toBe(180);
      expect(label(input, "en")).not.toMatch(/days 1-3|days 4-6/u);
    }
  });

  it("gives a dose on a later day once, on that day", () => {
    for (const input of views("Take 1 tablet on day 3"))
      expect(nextDueDoses(input, { ...query, limit: 5 }).map(at => at.slice(0, 10))).toEqual(["2026-03-04"]);
  });

  it.each([
    ["Inject 1 mL on day 1, day 8 and day 15", /Day 1, day 8 and day 15/u],
    ["Take 1 tablet on day 1 and on day 8", /day 1 and on day 8/iu]
  ])("does not reduce a list of days to one of them: %s", (source, stated) => {
    for (const input of views(source)) {
      expect(label(input, "en")).not.toMatch(/only/u);
      expect(label(input, "en")).toMatch(stated);
    }
  });

  it("keeps all three days without inventing a cycle start", () => {
    const [course, r5, r6] = views("Take 1 tablet on days 1, 8 and 15");
    for (const input of [course, r5]) expect(label(input, "en")).toBe("Take 1 tablet orally. On days 1, 8 and 15.");
    expect(label(r6, "en")).toBe("Take 1 tablet orally; Unresolved cycle timing (cycle days 1, 8, 15).");
  });

  it("does not read a day count or a monthly date as a treatment day", () => {
    expect(label(parseSig("Take 1 tablet every day 30 minutes before breakfast").fhir, "en"))
      .toBe("Take 1 tablet orally once daily 30 minutes before breakfast.");
    expect(label(parseSig("Take 1 tablet daily on days 1-14 of each month").fhir, "en"))
      .toBe("Take 1 tablet orally once daily on days 1–14 of each month.");
  });

  it("starts, rather than ends, a cadence longer than the named day", () => {
    const schedule = parseSig("Apply 1 patch on day 1, then replace every 3 days").meta.canonical.clauses[0].schedule;
    expect(schedule).toMatchObject({ treatmentStartOffsetDays: 0, period: 3, periodUnit: "d" });
    expect(schedule?.duration).toBeUndefined();
  });

  it("writes the days and weeks of a weight-based rate in full", () => {
    expect(label(parseSig("40 mg/kg/day").fhir, "en")).toContain("40 mg/kg/day");
    expect(label(parseSig("5 mg/kg/week IV").fhir, "en")).toContain("5 mg/kg/week");
  });
});
