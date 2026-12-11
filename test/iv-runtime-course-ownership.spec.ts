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

describe("a new cadence after a rate-only infusion", () => {
  const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC",
    durationValue: 3, durationUnit: "d" as const };
  it.each([
    ["Give 5 mg IV once, then infuse at 1 mg/hr for 6 hours, then daily", 3, 1],
    ["Infuse 1 mg/hr for 6 hours, then twice daily", 2, 2],
    ["Infuse at 1 mg/hr for 6 hours, then daily for 3 days", 2, 1]
  ] as const)("keeps the method but requires an amount in %s", (source, phases, frequency) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(phases);
      if (phases === 3) expect(course.stages[0].administrations[0].amounts?.[0].quantity)
        .toMatchObject({ value: 5, unit: "mg" });
      const rate = course.stages[phases - 2].administrations[0];
      expect(rate.amounts?.[0].rate).toMatchObject({ value: 1, unit: "mg/h" });
      expect(rate.amounts?.[0].quantity).toBeUndefined();
      expect(rate.schedule?.recurrence?.occurrenceDuration).toBe(6);
      const next = course.stages[phases - 1].administrations[0];
      expect(next.method?.coding?.[0].code).toBe("764794000");
      expect(next.amounts?.length ?? 0).toBe(0);
      expect(next.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
      expect(next.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrowError(
        expect.objectContaining({ code: "missing-dose" }));
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("continues an actual amount with its derived ratio", () => {
    const parsed = parseSig("Infuse 100 mL over 2 hours, then daily");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const next = importCanonicalCourse(input).stages[1].administrations[0];
      expect(next.amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(next.amounts?.[0].rateRatio?.denominator).toMatchObject({ value: 2, unit: "h" });
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(400);
    }
  });
});
