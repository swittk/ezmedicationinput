import { describe, expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig } from "../src/index";

function fresh<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

describe("registered Method with local flow before its measured Amount", () => {
  it.each([
    ["Infuse", 12, 60, 3, 8],
    ["Pump", 7, 80, 4, 20]
  ] as const)("keeps the distinct flow when the %s Amount closes after it",
    (method, rate, total, frequency, period) => {
      const source = method + " at " + rate + " mL/hr a total of " + total + " mL every " + period +
        " hours in " + frequency + " divided doses";
      const stock = getMedicationInstructionAction("infuse")!;
      const parsed = parseSig(source, method === "Pump" ? {
        instructionActionMap: { pump: { ...stock, code: "pump", display: method, aliases: ["pump"], i18n: {} } }
      } : undefined);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        expect(members[0].amounts).toHaveLength(1);
        expect(members[0].amounts![0]).toMatchObject({
          quantity: { value: total / frequency, unit: "mL" },
          rate: { value: rate, unit: "mL/h" }
        });
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency, period, periodUnit: "h" });
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(source);
    });

  it("does not manufacture an Amount from an independently authored rate", () => {
    const parsed = parseSig("Infuse at 12 mL/hr");
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const amounts = importCanonicalCourse(input).stages[0].administrations[0].amounts;
      expect(amounts).toHaveLength(1);
      expect(amounts![0].quantity).toBeUndefined();
      expect(amounts![0].rate).toMatchObject({ value: 12, unit: "mL/h" });
    }
  });
});
