import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig } from "../src";

it.each(["Infuse", "Pump"])("retains the selected %s method with its dimensional runtime", method => {
  const stock = getMedicationInstructionAction("infuse")!;
  const source = method + " at 125 mL/h over 8 hours";
  const parsed = parseSig(source, method === "Pump" ? { instructionActionMap: {
    pump: { ...stock, code: "pump", display: "Pump", aliases: ["pump"], i18n: {} }
  } } : undefined);
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.meta.canonical.clauses[0].method?.text).toBe(method);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const member = course.stages[0].administrations[0];
    expect(member.amounts?.[0]).toMatchObject({ rate: { value: 125, unit: "mL/h" } });
    expect(member.amounts?.[0].quantity).toBeUndefined();
    expect(member.schedule?.recurrence).toMatchObject({ occurrenceDuration: 8, occurrenceDurationUnit: "h" });
    expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
  }
});
