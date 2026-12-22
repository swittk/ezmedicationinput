import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-10-21T01:00:00+00:00";
const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z",
  timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: "d" as const };

function freshViews(text: string) {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))];
}

describe("the selected elapsed dependency owns its independently measured successor", () => {
  it.each([
    ["Take 1 tablet now then take 2 tablets after 6 hours", "tab", 360, "07:00"],
    ["Take 1 tablet now then inject 2 mL after 6 hours", "mL", 360, "07:00"],
    ["Take 1 tablet now then take 2 tablets in 30 minutes", "tab", 30, "01:30"],
    ["กิน 1 เม็ดทันที แล้วกิน 2 เม็ดหลัง 2 ชั่วโมง", "tab", 120, "03:00"]
  ] as const)("keeps both authored amounts and the elapsed endpoint in %s", (source, unit, delay, clock) => {
    for (const view of freshViews(source)) {
      const course = importCanonicalCourse(view);
      expect(course.stages).toHaveLength(2);
      const [first, successor] = course.stages.map(stage => {
        expect(stage.administrations).toHaveLength(1);
        return stage.administrations[0];
      });
      expect(first.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(first.delayMinutes).toBeUndefined();
      expect(successor.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit });
      expect(successor.delayMinutes).toBe(delay);
      expect(nextDueDoses(view, query)).toEqual([start, "2026-10-21T" + clock + ":00+00:00"]);
      if (unit === "tab") expect(calculateTotalUnits({ dosage: view, ...query }).totalUnits).toBe(3);
    }
  });
  it.each([
    ["as needed", true, "as needed"],
    ["for pain", true, "pain"],
    ["once", false, "once"]
  ] as const)("keeps a postposed %s on the independently measured elapsed successor", (tail, optional, wording) => {
    for (const view of freshViews("Take 2 tablets immediately, then take 1 tablet after 1 hour " + tail)) {
      const course = importCanonicalCourse(view);
      expect(course.stages).toHaveLength(2);
      const [first, successor] = course.stages.map(stage => stage.administrations[0]);
      expect(first.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(first.asNeeded).not.toBe(true);
      expect(first.delayMinutes).toBeUndefined();
      expect(successor.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(successor.delayMinutes).toBe(60);
      expect(successor.schedule?.recurrence?.count).toBe(optional ? undefined : 1);
      expect(Boolean(successor.asNeeded)).toBe(optional);
      if (optional) {
        expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).toContain(wording);
        expect(nextDueDoses(view, query)).toEqual([start]);
        expect(() => calculateTotalUnits({ dosage: view, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
      } else {
        expect(nextDueDoses(view, query)).toEqual([start, "2026-10-21T02:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: view, ...query }).totalUnits).toBe(3);
      }
    }
  });
});
