import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse, formatSig, nextDueDoses, calculateTotalUnits, toFhirR5Dosages,
  type ParseOptions } from "../src";
import { getMedicationInstructionAction } from "../src/instruction-action-terminology";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC",
  limit: 5, durationValue: 1, durationUnit: "d" as const };
function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeUndefined();
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("an explicit successor rate after a complete administration", () => {
  const provider = { instructionActionMap: { pump: {
    ...getMedicationInstructionAction("infuse")!, code: "pump", display: "Pump", aliases: ["pump"] } } };
  it.each([
    ["Infuse at 7 mg/hr for 2 hours, then 3.5 mg/hr for 4 hours", undefined],
    ["Infuse 7 mg/hr IV over 2 hours, then 3.5 mg/hr for 4 hours", undefined],
    ["Infuse at 7 mg/hr for 2 hours, and then 3.5 mg/hr for 4 hours", undefined],
    ["Infuse at 7 mg/hr for 2 hours followed by 3.5 mg/hr for 4 hours", undefined],
    ["Infuse at 7 mg/hr เป็นเวลา 2 ชั่วโมง แล้ว 3.5 mg/hr เป็นเวลา 4 ชั่วโมง", undefined],
    ["Pump at 7 mg/hr for 2 hours, then 3.5 mg/hr for 4 hours", provider]
  ] as const)("retains both measured runs in %s", (source, options) => {
    for (const input of views(source, options)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      for (let i = 0; i < 2; i++) {
        const member = course.stages[i].administrations[0];
        expect(member.method?.coding?.[0].code).toBe("764794000");
        expect(member.amounts?.[0].rate).toMatchObject({ value: i === 0 ? 7 : 3.5, unit: "mg/h" });
        expect(member.amounts?.[0].quantity).toBeUndefined();
        expect(member.schedule?.recurrence).toMatchObject({
          count: 1, occurrenceDuration: i === 0 ? 2 : 4, occurrenceDurationUnit: "h" });
      }
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T00:00:00+00:00", "2026-12-01T02:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 28, unit: "mg" });
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("3.5 mg/h");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("selects the nearest actual rate at each subsequent phase", () => {
    for (const input of views("Infuse at 7 mg/hr for 2 hours, then 3.5 mg/hr for 4 hours, then 2 mg/hr for 2 hours")) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages.map(stage => stage.administrations[0].amounts?.[0].rate?.value)).toEqual([7, 3.5, 2]);
      expect(nextDueDoses(input, query)).toEqual([
        "2026-12-01T00:00:00+00:00", "2026-12-01T02:00:00+00:00", "2026-12-01T06:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 32, unit: "mg" });
    }
  });

  it("keeps an explicit rate after a measured volume and a selected IV route", () => {
    for (const input of views("Infuse 100 mL IV over 30 minutes, then 50 mL/hr for 2 hours")) {
      const members = importCanonicalCourse(input).stages;
      expect(members[0].administrations[0].amounts?.[0].quantity).toMatchObject({ value: 100, unit: "mL" });
      expect(members[1].administrations[0].amounts?.[0].rate).toMatchObject({ value: 50, unit: "mL/h" });
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T00:00:00+00:00", "2026-12-01T00:30:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 200, unit: "mL" });
    }
  });

  it("keeps the unresolved runtime and rejects a partial total", () => {
    for (const input of views("Infuse at 7 mg/hr for 2 hours, then 3.5 mg/hr")) {
      const next = importCanonicalCourse(input).stages[1].administrations[0];
      expect(next.amounts?.[0].rate).toMatchObject({ value: 3.5, unit: "mg/h" });
      expect(next.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("does not lend an infusion method to an explicitly oral rate", () => {
    for (const input of views("Infuse at 7 mg/hr for 2 hours, then 3.5 mg/hr orally for 4 hours")) {
      const next = importCanonicalCourse(input).stages[1].administrations[0];
      expect(next.amounts?.[0].rate).toMatchObject({ value: 3.5, unit: "mg/h" });
      expect(next.route?.coding?.[0].code).toBe("26643006");
      expect(next.method).toBeUndefined();
    }
  });
});

describe("an infusion course without an administration runtime", () => {
  it.each([
    ["Infuse 2 mg/hr for 1 day, then IV at 1 mg/hr", undefined],
    ["Infuse 2 mg/hr เป็นเวลา 1 วัน แล้ว IV at 1 mg/hr", undefined],
    ["Pump 2 mg/hr for 1 day, then IV at 1 mg/hr", {
      instructionActionMap: { pump: { ...getMedicationInstructionAction("infuse")!,
        code: "pump", display: "Pump", aliases: ["pump"] } } }]
  ] as const)("keeps the selected method and unequal rates without a bolus in %s", (source, options) => {
    for (const input of views(source, options)) {
      const stages = importCanonicalCourse(input).stages;
      expect(stages).toHaveLength(2);
      const [first, second] = stages.map(stage => stage.administrations[0]);
      const length = first.schedule?.recurrence?.courseLength;
      expect(length?.value).toBe(1);
      expect(length?.code ?? length?.unit).toBe("d");
      for (const [member, rate] of [[first, 2], [second, 1]] as const) {
        expect(member.method?.coding?.[0].code).toBe("764794000");
        expect(member.amounts?.[0].rate).toMatchObject({ value: rate, unit: "mg/h" });
        expect(member.amounts?.[0].quantity).toBeUndefined();
        expect(member.schedule?.recurrence?.occurrenceDuration).toBeUndefined();
      }
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "infusion-duration-required" }));
    }
  });
  it("keeps the earlier tablet's visits when a separate infusion has no runtime", () => {
    for (const input of views("Take 2 tablets at 12:00. Infuse 2 mg/hr for 1 day")) {
      const [first, second] = importCanonicalCourse(input).stages[0].administrations;
      expect(first.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(second.method?.coding?.[0].code).toBe("764794000");
      expect(second.amounts?.[0].rate).toMatchObject({ value: 2, unit: "mg/h" });
      expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2026-12-01T12:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "infusion-duration-required" }));
    }
  });
});
