import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, getMedicationInstructionAction, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const at = "2026-12-01T00:00:00Z", query = { orderedAt: at, from: at, timeZone: "UTC", limit: 3 };
function views(input: ReturnType<typeof parseSig>) {
  return [input.meta.canonical.course!, input.fhir, input.fhirNext, toFhirR5Dosages(input.fhirNext)]
    .map(w => JSON.parse(JSON.stringify(w)) as typeof w);
}
function supplied(dosage: ReturnType<typeof views>[number]) {
  return calculateTotalUnits({ ...query, dosage, durationValue: 3, durationUnit: FhirPeriodUnit.Day });
}
function pump(introducer: string): ParseOptions {
  return { instructionActionMap: { pump: { ...getMedicationInstructionAction("infuse")!, code: "pump",
    display: "Pump", aliases: ["pump"], administrationDurationIntroducers: [introducer] } } };
}

it.each([
  ["Infuse IV at 2 mL/h for 12 hours", "Infuse", 2, 12, undefined],
  ["Infuse IV at 10 mL/h for 8 hours.", "Infuse", 10, 8, undefined],
  ["Pump IV at 2 mL/h for 12 hours", "Pump", 2, 12, pump("for")]
] as const)("keeps the selected Method with its genuine rate, Route, and runtime: %s", (text, method, rate, h, options) => {
  const input = parseSig(text, options);
  expect(input.meta.leftoverText).toBeUndefined();
  for (const wire of views(input)) {
    const a = importCanonicalCourse(wire).stages[0].administrations[0];
    expect(a.method?.text).toBe(method);
    expect(a.route?.coding?.[0].code).toBe("47625008");
    expect(a.amounts).toMatchObject([{ rate: { value: rate, unit: "mL/h" } }]);
    expect(a.amounts?.[0].quantity).toBeUndefined();
    expect(a.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: h, occurrenceDurationUnit: "h" });
    expect(nextDueDoses(wire, query)).toEqual(["2026-12-01T00:00:00+00:00"]);
    expect(supplied(wire)).toMatchObject({ totalUnits: rate * h, unit: "mL" });
  }
});

it.each([["IV at 2 mL/h for 12 hours", undefined, undefined],
  ["Inject IV at 2 mL/h for 12 hours", "Inject", undefined],
  ["Pump IV at 2 mL/h for 12 hours", undefined, pump("in")]] as const)(
  "never supplies an unselected infusion Method: %s", (text, method, options) => {
    for (const wire of views(parseSig(text, options))) {
      expect(importCanonicalCourse(wire).stages[0].administrations[0].method?.text).toBe(method);
    }
  });

it("does not reauthorize a prohibited IV infusion", () => {
  for (const wire of views(parseSig("Do not infuse IV at 2 mL/h for 12 hours"))) {
    expect(nextDueDoses(wire, query)).toEqual([]);
    expect(() => supplied(wire)).toThrow(/missing/i);
  }
});
