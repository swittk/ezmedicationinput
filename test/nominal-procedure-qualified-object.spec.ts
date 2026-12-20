import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const inspect = { code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
  realizer: "object-duration" as const, argumentParser: "object-duration" as const };
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  durationValue: 4, durationUnit: FhirPeriodUnit.Day, limit: 8 };

it.each([
  ["Inspect for fever PRN once", false], ["Inspect for fever PRN once and take 1 tablet twice daily", true],
  ["Take 1 tablet twice daily and inspect for fever PRN once", true],
] as const)("keeps the count and need on their registered procedure: %s", (source, hasDose) => {
  const parsed = parseSig(source, { instructionActionMap: { inspect } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    const observation = row.syntax?.instructionGraph?.actions.find(action => action.predicate.semanticClass === "observe");
    expect(observation?.args).toMatchObject([
      { role: "object", relation: "for", text: "fever" }, { role: "manner", asNeeded: true },
      { role: "time", quantity: { value: 1 } }
    ]);
    expect(row.asNeeded).toBeFalsy();
    if (!hasDose) expect(nextDueDoses(input, query)).toEqual([]);
    else {
      expect(row.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(row.schedule?.recurrence?.count).toBeUndefined();
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(8);
      expect(nextDueDoses(input, query)).toHaveLength(8);
    }
  }
});

it.each([
  ["Inspect for fever PRN on Monday and Friday at 8 am and take 1 tablet twice daily", "Monday and Friday", "08:00:00"],
  ["Take 1 tablet twice daily and inspect for fever PRN on Mondays at 8 am", "Mondays", "08:00:00"],
] as const)("keeps the whole weekday and clock on a registered procedure: %s", (source, days, clock) => {
  const parsed = parseSig(source, { instructionActionMap: { inspect } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    const observation = row.syntax?.instructionGraph?.actions.find(action => action.predicate.semanticClass === "observe");
    expect(observation?.args).toMatchObject([
      { role: "object", text: "fever" }, { role: "manner", asNeeded: true },
      { role: "time", relation: "on", text: days }, { role: "time", normalized: clock }
    ]);
    expect(row.schedule?.recurrence?.dayOfWeek).toBeUndefined();
    expect(row.schedule?.recurrence?.clocks).toBeUndefined();
    expect(nextDueDoses(input, query)).toHaveLength(8);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(8);
  }
});
