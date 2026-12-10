import { expect, it } from "vitest";
import {
  parseSig, formatSig, importCanonicalCourse, toFhirR5Dosages, nextDueDosesDetailed,
  calculateTotalUnits, FhirPeriodUnit
} from "../src";

it("partitions the daily count without repeating it on the held meal and independent clock", () => {
  const source = "Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 20:00 for 7 days; " +
    "hold the before-breakfast dose if dizzy; then take 2 tablets at the same times for 7 days.";
  const p = parseSig(source), original = structuredClone(p);
  const fresh = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  for (const input of [p.meta.canonical.course!, fresh(toFhirR5Dosages(p.fhir, p.course)), fresh(p.fhirNext)]) {
    const before = structuredClone(input), stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(2);
    for (const stage of stages) {
      const members = stage.administrations;
      expect(members).toHaveLength(3);
      expect(members.filter(m => !m.choice)).toHaveLength(1);
      expect(members.find(m => !m.choice)?.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      for (const m of members) {
        expect(m.schedule?.recurrence?.frequency).toBe(1);
        expect(m.schedule?.code?.coding?.some(c => c.code === "BID")).not.toBe(true);
      }
    }
    expect(stages[0].administrations.filter(m => m.predicate)).toHaveLength(1);
    expect(stages[0].administrations.find(m => m.predicate)?.schedule?.recurrence?.anchors).toEqual(["ACM"]);
    expect(stages[1].administrations.some(m => m.predicate)).toBe(false);
    for (const [anchor, time] of [["ACM", "07:30"], ["PCM", "09:00"]] as const) {
      const choice = stages[0].administrations.find(m => m.schedule?.recurrence?.anchors?.[0] === anchor)!.choice!;
      const q = { from: "2027-01-08T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
        limit: 2, eventClock: { CM: "08:00" }, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(input, q).map(d => [d.time, d.administration.amounts[0].quantity?.value]))
        .toEqual([time, "20:00"].map(t => ["2027-01-08T" + t + ":00+00:00", 2]));
      expect(calculateTotalUnits({ dosage: input, ...q, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "tab" });
    }
    const normalized = (locale: "en" | "th") => formatSig(input, "long", { locale, realizationMode: "normalized" });
    expect(normalized("en")).not.toContain("twice daily");
    expect(normalized("th")).not.toContain("วันละ 2 ครั้ง");
    expect(input).toStrictEqual(before);
  }
  expect(p).toStrictEqual(original);
});
