import { expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const inspect = { code: "inspect", display: "Inspect", semanticClass: "observe", procedural: true,
  realizer: "object-duration" as const, argumentParser: "object-duration" as const };
const query = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC",
  durationValue: 4, durationUnit: FhirPeriodUnit.Day, limit: 8 };

it.each([
  ["Check blood pressure PRN once", "blood pressure", "once", false],
  ["Inspect heart rate PRN once and take 1 tablet twice daily", "heart rate", "once", true],
  ["Take 1 tablet twice daily and check blood pressure PRN once", "blood pressure", "once", true],
  ["Monitor systolic blood pressure PRN every 6 hours", "systolic blood pressure", "every 6 hours", false],
] as const)("keeps a direct measurement distinct from its own need and time: %s", (text, name, time, hasDose) => {
  const parsed = parseSig(text, { instructionActionMap: { inspect } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    const frame = row.syntax?.instructionGraph?.actions.find(a => a.predicate.semanticClass === "observe");
    expect(frame?.args).toMatchObject([{ role: "object", text: name }, { role: "manner", asNeeded: true }, { role: "time", text: time }]);
    expect(row.asNeeded).toBeFalsy();
    if (hasDose) {
      expect(row.schedule?.recurrence?.frequency).toBe(2);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(8);
      expect(nextDueDoses(input, query)).toHaveLength(8);
    } else expect(nextDueDoses(input, query)).toEqual([]);
  }
});

it("keeps PRN inside the selected provider-defined object, not a need on its procedure", () => {
  const parsed = parseSig("Check meter PRN every 6 hours", { instructionConceptMap: {
    "meter PRN": { role: AdviceArgumentRole.Object, code: "meter-prn", display: "meter PRN" }
  } });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)), structuredClone(parsed.fhirNext)]) {
    const row = importCanonicalCourse(input).stages[0].administrations[0], args = row.syntax?.instructionGraph?.actions[0]?.args;
    expect(args).toMatchObject([{ role: "object", conceptId: "meter-prn", text: "meter PRN" }, { role: "time", text: "every 6 hours" }]);
    expect(row.asNeeded).toBeFalsy();
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});
