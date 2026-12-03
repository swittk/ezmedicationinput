import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse, formatSig, nextDueDoses, calculateTotalUnits, toFhirR5Dosages } from "../src";
import { getMedicationInstructionAction } from "../src/instruction-action-terminology";

describe("explicit IV runtime and course ownership", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    ["Give 500 mg IV over 30 minutes every 8 hours for 7 days", 500, "mg"],
    ["Give 0.5 g IV over 30 minutes every 8 hours for 7 days", 0.5, "g"],
    ["Infuse 500 mL IV over 30 minutes every 8 hours for 7 days", 500, "mL"]
  ] as const)("retains both authored durations in %s", (source, value, unit) => {
    const parsed = parseSig(source), original = JSON.stringify(parsed);
    const native = parsed.meta.canonical.course!;
    for (const input of [native, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0], repeat = member.schedule?.recurrence;
      expect(member.amounts?.[0].quantity).toMatchObject({ value, unit });
      expect(repeat).toMatchObject({ occurrenceDuration: 30, occurrenceDurationUnit: "min", period: 8,
        periodUnit: "h", courseLength: { value: 7 } });
      expect(repeat?.courseLength?.code ?? repeat?.courseLength?.unit).toBe("d");
      const due = nextDueDoses(input, { ...query, limit: 30 });
      expect(due).toEqual(Array.from({ length: 21 }, (_, i) => "2027-01-0" + (1 + Math.floor(i / 3)) +
        "T" + String(i % 3 * 8).padStart(2, "0") + ":00:00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: value * 21, unit, quantityKind: "scheduled" });
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toContain("over 30 minutes for 7 days");
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toContain("30 นาที");
      expect(thai).toContain("7 วัน");
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it("retains a course without inventing an IV runtime", () => {
    const parsed = parseSig("Give 500 mg IV every 8 hours for 7 days");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(member.schedule?.recurrence?.courseLength?.value).toBe(7);
      expect(member.amounts?.[0].rateRatio).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 10500, unit: "mg" });
    }
  });

  it.each([[], ["in"]].map(licenses => ({ licenses })))("respects the selected action's duration license $licenses", ({ licenses }) => {
    const definition = { ...getMedicationInstructionAction("give")!, administrationDurationIntroducers: licenses };
    const options = { instructionActionMap: { give: definition } }, before = JSON.stringify(options);
    const parsed = parseSig("Give 500 mg IV over 30 minutes", options);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(member.amounts?.[0].rateRatio).toBeUndefined();
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 500, unit: "mg" });
    }
    expect(JSON.stringify(options)).toBe(before);
  });
});
