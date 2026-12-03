import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse, projectCanonicalCourse, toFhirR5Dosages, formatSig, nextDueDoses,
  calculateTotalUnits, TIMING_OFFSET_MIN_EXTENSION_URL, TIMING_OFFSET_MAX_EXTENSION_URL } from "../src";

describe("qualified event-offset source ownership", () => {
  const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
    eventClock: { ACM: "08:00" }, clockDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } };
  it.each([">= 30 to 60", ">= 30-60", "<= 30-60", "≥ 30-60", "≤ 30-60", "more than 30",
    "less than 30", "> 30", "< 30", ">30", "<30", "at least 30 to 60"])
  ("keeps %s as one complete authored offset without an exact event", qualifier => {
    const phrase = qualifier + " minutes before breakfast";
    const source = "Take 1 tablet " + phrase + " daily", parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages).toHaveLength(1);
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(rows[0].timing?.repeat?.when).toBeUndefined();
      expect(rows[0].timing?.repeat?.offset).toBeUndefined();
      expect(rows[0].timing?.repeat?.boundsDuration).toBeUndefined();
      expect(rows[0].timing?.repeat?.extension?.some(extension => extension.url.includes("timing-offset"))).not.toBe(true);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase();
        expect(text.split(phrase.toLowerCase())).toHaveLength(2);
      }
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    [">= 30", TIMING_OFFSET_MIN_EXTENSION_URL],
    ["at least 30", TIMING_OFFSET_MIN_EXTENSION_URL],
    [">=30", TIMING_OFFSET_MIN_EXTENSION_URL],
    ["≥30", TIMING_OFFSET_MIN_EXTENSION_URL],
    [", >=30", TIMING_OFFSET_MIN_EXTENSION_URL],
    ["<=30", TIMING_OFFSET_MAX_EXTENSION_URL],
    ["≤30", TIMING_OFFSET_MAX_EXTENSION_URL]
  ])("retains the existing inclusive bound: %s", (qualifier, extensionUrl) => {
    const parsed = parseSig("Take 1 tablet " + qualifier + " minutes before breakfast daily");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.timing?.repeat?.when).toEqual(["ACM"]);
      expect(row.timing?.repeat?.extension).toContainEqual({ url: extensionUrl, valueInteger: 30 });
      expect(row.timing?.repeat?.offset).toBeUndefined();
    }
  });

  it("retains the independently executable exact offset", () => {
    const parsed = parseSig("Take 1 tablet 30 minutes before breakfast daily");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.timing?.repeat).toMatchObject({ when: ["ACM"], offset: 30 });
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2027-01-01T07:30:00+00:00", "2027-01-02T07:30:00+00:00"
      ]);
    }
  });
});
