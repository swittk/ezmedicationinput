import { describe, expect, it } from "vitest";
import { parseClauseSign } from "../src/parser";
import { parseSig, formatSig, importCanonicalCourse, getMedicationInstructionAction,
  nextDueDoses, calculateTotalUnits } from "../src/index";
import { FhirPeriodUnit, type ParseOptions } from "../src/types";

describe("selected duration valence before canonical projection", () => {
  const fixtures = [
    { source: "Infuse for 30 minutes to 1 hour", expected: {
      administrationDuration: 30, administrationDurationUnit: "min",
      administrationDurationRange: { low: { value: 30, unit: "min" }, high: { value: 1, unit: "h" } }
    }, absent: ["duration", "count", "administrationDurationMax"] },
    { source: "Infuse for between 30 minutes and 1 hour", expected: {
      administrationDuration: 30, administrationDurationUnit: "min", administrationDurationMax: 60,
      administrationDurationRange: { low: { value: 30, unit: "min" }, high: { value: 1, unit: "h" } }, count: 1
    }, absent: ["duration"] },
    { source: "Infuse 100 mL IV at 08:00 for 30 minutes daily", expected: {
      administrationDuration: 30, administrationDurationUnit: "min", frequency: 1, period: 1, periodUnit: "d"
    }, absent: ["duration", "count"] },
    { source: "Infuse 100 mL IV daily at 08:00 for 3 days", expected: {
      duration: 3, durationUnit: "d", frequency: 1, period: 1, periodUnit: "d"
    }, absent: ["administrationDuration", "count"] },
    { source: "Infuse 100 mL every 8 hours for 24 hours", expected: {
      duration: 24, durationUnit: "h", period: 8, periodUnit: "h"
    }, absent: ["administrationDuration", "count"] },
    { source: "Infuse 100 mL daily on 5 October 2026 at 08:00 for 30 minutes", expected: {
      duration: 30, durationUnit: "min", frequency: 1, period: 1, periodUnit: "d"
    }, absent: ["administrationDuration", "count"] },
    { source: "Infuse for 30 minutes daily for 3 days", expected: {
      administrationDuration: 30, administrationDurationUnit: "min",
      duration: 3, durationUnit: "d", frequency: 1, period: 1, periodUnit: "d"
    }, absent: ["count"] },
    { source: "Infuse 100 mL over 2 hours starting the next day", expected: {
      administrationDuration: 2, administrationDurationUnit: "h", treatmentStartOffsetDays: 1
    }, absent: ["duration", "count"] }
  ];
  it.each(fixtures)("selects clinical duration scope before lowering: $source", ({ source, expected, absent }) => {
    const sign = parseClauseSign(source)!;
    expect(sign.synsem.head.schedule).toMatchObject(expected);
    for (const field of absent)
      expect((sign.synsem.head.schedule as Record<string, unknown>)[field]).toBeUndefined();
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].schedule).toMatchObject(expected);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const saved = JSON.stringify(input);
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
          .toBe(formatSig(parsed.meta.canonical.course!, "long", { locale, realizationMode: "normalized" }));
      expect(importCanonicalCourse(input).instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("honors a caller's selected duration license in the grammar and both wire views", () => {
    const definition = { ...getMedicationInstructionAction("infuse")!, code: "pump", display: "Pump",
      aliases: ["pump"], i18n: {}, administrationDurationIntroducers: ["in"] };
    const options: ParseOptions = { instructionActionMap: { pump: definition } };
    const source = "Pump 100 mL for 30 minutes";
    const sign = parseClauseSign(source, options)!;
    expect(sign.synsem.head.schedule).toMatchObject({ duration: 30, durationUnit: "min" });
    expect(sign.synsem.head.schedule?.administrationDuration).toBeUndefined();
    const parsed = parseSig(source, options);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.courseLength).toMatchObject({ value: 30 });
      expect(recurrence?.occurrenceDuration).toBeUndefined();
    }
  });

  it("retains the elapsed relation until a licensed inherited head binds its daughter", () => {
    const daughter = parseClauseSign("14 mg over 4 hours")!;
    expect(daughter.synsem.head.method).toBeUndefined();
    expect(daughter.synsem.valence.temporal?.durations).toMatchObject([
      { kind: "duration", introducer: "over", sourceRange: { start: 6, end: 18 } }
    ]);
    const source = "Infuse 14 mg over 2 hours, then 14 mg over 4 hours";
    const parsed = parseSig(source);
    const query = { orderedAt: "2026-12-05T08:00:00Z", from: "2026-12-05T08:00:00Z", timeZone: "UTC", limit: 3 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const saved = JSON.stringify(input);
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      expect(stages.map(stage => stage.administrations[0].schedule?.recurrence?.occurrenceDuration)).toEqual([2, 4]);
      expect(stages.every(stage => stage.administrations[0].schedule?.recurrence?.courseLength === undefined)).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(["2026-12-05T08:00:00+00:00", "2026-12-05T10:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 28, unit: "mg", quantityKind: "scheduled" });
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});

describe("elapsed duration before a measured infusion", () => {
  const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC",
    limit: 3, durationValue: 6, durationUnit: "h" as const };
  const pump = (licenses: string[]): ParseOptions => ({ instructionActionMap: { pump: {
    ...getMedicationInstructionAction("infuse")!, code: "pump", display: "Pump", aliases: ["pump"],
    i18n: {}, administrationDurationIntroducers: licenses
  } } });
  it.each([
    "Infuse 100 mL over 30 minutes, then over 2 hours, infuse 200 mL",
    "Drip 100 mL over 30 minutes; then over 2 hours, 200 mL",
    "Infuse 100 mL over 30 minutes แล้ว over 2 ชั่วโมง, 200 mL",
    "Pump 100 mL in 30 minutes, then over 2 hours, 200 mL"
  ])("licenses the local or inherited duration of %s", source => {
    const options = pump(["over", "in"]);
    const p = parseSig(source, options);
    expect(p.meta.leftoverText).toBeUndefined();
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const second = stages[1].administrations[0];
      expect(second.amounts?.[0].quantity).toMatchObject({ value: 200, unit: "mL" });
      expect(second.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 2, occurrenceDurationUnit: "h" });
      expect(second.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(second.delayMinutes).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T00:00:00+00:00", "2026-12-01T00:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 300, unit: "mL" });
      expect(formatSig(input, "long", { ...options, locale: "th", realizationMode: "normalized" })).toContain("2 ชั่วโมง");
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("keeps a duration range intact without inferring a point rate", () => {
    const p = parseSig("Infuse 100 mL over 30 minutes, then over 30 to 60 minutes, 200 mL");
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const m = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages[1].administrations[0];
      expect(m.schedule?.recurrence?.occurrenceDurationRange).toMatchObject({
        low: { value: 30, unit: "min" }, high: { value: 60, unit: "min" }
      });
      expect(m.amounts?.[0].rateRatio).toBeUndefined();
    }
  });
  it.each(["Pump 100 mL in 30 minutes, then over 2 hours, 200 mL",
    "Infuse 100 mL over 30 minutes, then over 2 hours, take 1 tablet"])(
    "requires a licensed duration head in %s", source => {
      const p = parseSig(source, pump(["in"]));
      for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view));
        const all = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(all).toHaveLength(2);
        expect(all[1].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
        expect(all[1].schedule?.recurrence?.courseLength).toBeUndefined();
        expect(nextDueDoses(input, query)).toEqual(["2026-12-01T00:00:00+00:00"]);
        expect(() => calculateTotalUnits({ dosage: input, ...query }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
      }
    });
});

describe("scalar duration of an inherited administration", () => {
  it.each(["over 2 hours, 200 mL", "200 mL in 2 hours", "200 mL over 2 hours"])(
    "keeps the measured method available to the next occurrence after %s", middle => {
      const source = "Infuse 100 mL over 30 minutes, then " + middle + ", then 100 mL over 30 minutes";
      const p = parseSig(source);
      const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z",
        timeZone: "UTC", limit: 4, durationValue: 6, durationUnit: "h" as const };
      expect(p.meta.canonical.clauses[1].clinicalQuantity).toMatchObject({
        representation: "dose-with-rate-ratio", status: "resolved",
        numerator: { value: 200, unit: "mL", dimension: "volume" },
        denominators: [{ value: 2, unit: "h", dimension: "time" }]
      });
      for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
        const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
        const stages = importCanonicalCourse(input).stages;
        expect(stages.map(stage => stage.administrations.map(m => m.method?.coding?.[0].code)))
          .toEqual([["764794000"], ["764794000"], ["764794000"]]);
        const amount = stages[1].administrations[0].amounts?.[0];
        expect(amount?.rateRatio).toMatchObject({
          numerator: { value: 200, unit: "mL" }, denominator: { value: 2, unit: "h" }
        });
        expect(nextDueDoses(input, query)).toEqual(["2026-12-01T00:00:00+00:00",
          "2026-12-01T00:30:00+00:00", "2026-12-01T02:30:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 400, unit: "mL" });
        expect(JSON.stringify(input)).toBe(before);
      }
    });
});
