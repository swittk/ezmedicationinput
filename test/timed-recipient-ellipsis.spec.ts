import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const query = {
  orderedAt: "2026-10-21T01:00:00Z", from: "2026-10-21T01:00:00Z", timeZone: "UTC",
  durationValue: 1, durationUnit: "d" as const, limit: 4
};

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

describe("recurring schedules on coordinated recipients", () => {
  it.each([
    "Apply to the right arm every 8 hours and to the left arm every 12 hours.",
    "ทาแขนขวาทุก 8 ชั่วโมง และแขนซ้ายทุก 12 ชั่วโมง"
  ])("keeps each interval with its site without manufacturing an amount in %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of views(parsed)) {
      const before = structuredClone(input), stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(1);
      const members = stages[0].administrations;
      expect(members.map(m => m.target?.text)).toEqual(["right arm", "left arm"]);
      expect(members.map(m => m.schedule?.recurrence)).toMatchObject([
        { period: 8, periodUnit: "h" }, { period: 12, periodUnit: "h" }
      ]);
      for (const m of members) expect(m.amounts ?? []).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/every 8 hours.*right arm.*every 12 hours.*left arm/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/แขนขวา.*ทุก 8 ชั่วโมง.*แขนซ้าย.*ทุก 12 ชั่วโมง/);
      expect(() => calculateTotalUnits({ dosage: input, ...query }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      expect(nextDueDoses(input, query).map(time => time.slice(11, 16))).toEqual(["01:00", "01:00", "09:00", "13:00"]);
      expect(input).toEqual(before);
    }
  });

  it("shares an authored dose across compatible eyes and preserves an explicit replacement", () => {
    for (const explicit of [false, true]) {
      const parsed = parseSig("Instill 1 drop in right eye every 8 hours and " +
        (explicit ? "2 drops " : "") + "in left eye every 12 hours.");
      for (const input of views(parsed)) {
        const members = importCanonicalCourse(input).stages[0].administrations;
        expect(members.map(m => [m.target?.text, m.amounts?.[0].quantity?.value, m.schedule?.recurrence?.period]))
          .toEqual([["right eye", 1, 8], ["left eye", explicit ? 2 : 1, 12]]);
        expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(explicit ? 7 : 5);
      }
    }
  });

  it("keeps a choice between independently timed sites unresolved", () => {
    const parsed = parseSig("Apply 1 g to the right arm every 8 hours or to the left arm every 12 hours.");
    for (const input of views(parsed)) {
      const [right, left] = importCanonicalCourse(input).stages[0].administrations;
      expect(right.choice?.groupId).toBeDefined();
      expect(right.choice?.groupId).toBe(left.choice?.groupId);
      expect(right.choice?.branchId).not.toBe(left.choice?.branchId);
      expect(() => nextDueDoses(input, query)).toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(() => calculateTotalUnits({ dosage: input, ...query }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    }
  });

  it.each(["Zorbix", "left eye"])("does not read the interval as a dose when the donor cannot select %s", site => {
    const parsed = parseSig("Apply to the right arm every 8 hours and to " + site + " every 12 hours.");
    expect(parsed.meta.leftoverText).toContain(site + " every 12 hours");
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts ?? []).toEqual([]);
      expect(members[0].schedule?.recurrence?.period).toBe(8);
    }
  });
});
