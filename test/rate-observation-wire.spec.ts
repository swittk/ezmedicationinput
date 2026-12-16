import { expect, it } from "vitest";
import { getMedicationInstructionAction, importCanonicalCourse, parseSig } from "../src";

it.each([" then ", "; ", " and ", ", and "])("retains rate before independent observation with %j", connective => {
  const source = "Infuse at 100 mL/h" + connective + "observe for 30 minutes";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhirNext.renderedInstruction).toBe(source);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].amounts).toMatchObject([{ rate: { value: 100, unit: "mL/h" } }]);
    expect(members[0].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
    expect(members[1].amounts?.length ?? 0).toBe(0);
    expect(members[1].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "observe" }, args: [{ role: "duration", quantity: { value: 30, unit: "min" } }] }
    ]);
  }
});

it("preserves a registered observation predicate and its own Duration", () => {
  const observe = getMedicationInstructionAction("observe")!;
  const source = "Take 1 tablet and watch symptoms for 20 minutes";
  const parsed = parseSig(source, { instructionActionMap: { "watch symptoms": {
    ...observe, code: "watch-symptoms", display: "Watch symptoms", aliases: ["watch symptoms"], i18n: {}
  } } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence?.occurrenceDuration).toBeUndefined();
    expect(members[1].amounts?.length ?? 0).toBe(0);
    expect(members[1].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "watch-symptoms" }, args: [{ role: "duration", quantity: { value: 20, unit: "min" } }] }
    ]);
  }
});
