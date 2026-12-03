import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse, toFhirR5Dosages, formatSig, nextDueDoses, calculateTotalUnits } from "../src";

describe("selected schedule source coverage", () => {
  const sourceBase = "1 tablet daily 30 minutes before exercise, then 2 tablets 45 minutes before exercise from day 8";
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it.each(["", "; zorbex the blue clinic note"])("covers the typed phase and timing once while retaining independent text %s", tail => {
    const source = sourceBase + tail, parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const members = course.stages.map(stage => stage.administrations[0]);
      expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      expect(members.map(member => member.schedule?.recurrence?.activityTiming?.[0].offset)).toEqual([30, 45]);
      expect(course.stages[1].start?.displacement).toMatchObject({ value: 7, unit: "d" });
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).toLowerCase();
      expect(english.match(/before exercise/g)).toHaveLength(2);
      expect(english.match(/from day 8/g)).toHaveLength(1);
      expect(thai.match(/ออกกำลังกาย/g)).toHaveLength(2);
      expect(thai).not.toContain("before exercise from day 8");
      if (tail) for (const text of [english, thai]) expect(text.match(/zorbex the blue clinic note/g)).toHaveLength(1);
      expect(nextDueDoses(input, { ...query, limit: 10 })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 10, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 13, unit: "tab", quantityKind: "maximum" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
  it("retains an unrecognized event nominal beside selected schedule fields", () => {
    const source = "Take 1 tablet daily 30 minutes before the unusual ward activity from day 8", parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.match(/unusual ward activity/g)).toHaveLength(1);
      }
      expect(importCanonicalCourse(input).instruction).toBe(source);
    }
  });
});
