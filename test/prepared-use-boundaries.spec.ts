import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse
} from "../src/index";

describe("prepared use respects selected constituent boundaries", () => {
  const query = {
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
  };

  it.each([
    " max 3 times daily", ", max 3 times daily", "; max 3 times daily", "; max 3 times per day"
  ])("keeps a complete maximum from inventing a recurrence: %s", maximum => {
    const source = "Dissolve 1 tablet in water and drink immediately" + maximum;
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.when).toEqual(["IMD"]);
      expect(row.timing?.repeat?.frequency).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceCap).toEqual({ max: 3, period: 1, periodUnit: "d" });
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    "Dissolve 1 tablet in water and drink at 08:00, 14:00, and 20:00 immediately for 7 days",
    "Dissolve 1 tablet in water and drink immediately at 08:00, 14:00, and 20:00 for 7 days",
    "Dissolve 1 tablet in water and drink at 08:00, 14:00 and 20:00 immediately for 7 days",
    "Take 1 tablet at 08:00, 14:00, and 20:00 for 7 days"
  ])("retains complete clocks across list separators: %s", source => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const row = projectCanonicalCourse(course).fhir[0];
      expect(course.stages).toHaveLength(1);
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.timeOfDay).toEqual(["08:00:00", "14:00:00", "20:00:00"]);
      expect(row.timing?.repeat?.when).toBeUndefined();
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T14:00:00+00:00",
        "2027-01-01T20:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 21, unit: "tab", quantityKind: "scheduled" });
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("does not borrow a later opaque warning's weekday as preparation recurrence", () => {
    const warning = "Do not frobnicate on Mondays";
    const source = "Dissolve 1 tablet in water and drink immediately; " + warning;
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat?.when).toEqual(["IMD"]);
      expect(row.timing?.repeat?.frequency).toBeUndefined();
      expect(row.timing?.repeat?.dayOfWeek).toBeUndefined();
      expect(member.syntax?.instructionGraph?.opaqueSpans)
        .toContainEqual(expect.objectContaining({ text: warning }));
      expect(member.syntax?.instructionGraph?.actions.some(frame => frame.predicate.lemma === "frobnicate")).toBe(false);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(warning);
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00"]);
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});
