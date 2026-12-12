import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2, frequencyDefaults: { byFrequency: { "freq:1/d": ["10:00"] } }
};

describe("measured activity phases", () => {
  it.each([
    ["after", "the end of the dressing change"],
    ["before", "the end of dressing change"],
    ["after", "the end of exercise"],
    ["after", "the end of the dressing change at 10 am"],
    ["after", "the end of the dressing change at 10 am and 2 pm"]
  ])("keeps one unencoded reference %s %s", (relation, text) => {
    const source = "Take 1 tablet 30 minutes " + relation + " " + text;
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const recurrence = members[0].schedule?.recurrence;
      expect(recurrence?.activityTiming).toEqual([{ relation, activity: { text }, offset: 30 }]);
      expect(recurrence?.clocks).toBeUndefined();
      expect(recurrence?.anchors).toBeUndefined();
      expect(recurrence?.frequency).toBeUndefined();
      for (const locale of ["en", "th"]) {
        const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(label.split(text)).toHaveLength(2);
        expect(label).toContain("30");
      }
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(/activity.*resolved administration times/iu);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it.each([
    ["Take 1 tablet at 8 am and 2 tablets 30 minutes after the end of the dressing change", 0, "08:00:00"],
    ["Take 1 tablet at 8 am; take 2 tablets 30 minutes after the end of the dressing change at 10 am", 0, "08:00:00"],
    ["Take 1 tablet 30 minutes after the end of the dressing change and 2 tablets at 8 pm", 1, "20:00:00"],
    ["Take 1 tablet 30 minutes after the end of the dressing change; take 2 tablets at 8 pm", 1, "20:00:00"]
  ] as [string, number, string][])("keeps the independent clock on its own dose in %s", (source, clock, time) => {
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir),
      fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      const scheduled = members[clock].schedule?.recurrence;
      expect(scheduled?.clocks).toEqual([time]);
      expect(scheduled?.activityTiming).toBeUndefined();
      const relative = members[1 - clock].schedule?.recurrence;
      expect(relative?.clocks).toBeUndefined();
      const text = "the end of the dressing change" + (source.includes("10 am") ? " at 10 am" : "");
      expect(relative?.activityTiming).toEqual([{ relation: "after", activity: { text }, offset: 30 }]);
      const dates = ["2027-01-01", "2027-01-02"].map(day => day + "T" + time + "+00:00");
      expect(nextDueDoses(input, query)).toEqual(dates);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });
});
