import { expect, it } from "vitest";
import { evaluateMedicationCondition, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  ["Take 1 tablet at 07:00; if SBP > 160, take 2 tablets at noon.", 1, "tab", "07", 2, "sbp", 160],
  ["Inject 5 units at 08:00. If temperature is over 38, take 1 tablet at noon.", 5, "U", "08", 1, "temperature", 38]
] as const)("keeps the measured condition on its own dose in %s", (source, originalAmount, unit, hour, guardedAmount, name, value) => {
  const result = parseSig(source);
  for (const dosage of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)), JSON.parse(JSON.stringify(result.fhirNext))]) {
    const members = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0]).toMatchObject({ amounts: [{ quantity: { value: originalAmount, unit } }] });
    expect(members[0].predicate).toBeUndefined();
    expect(members[1]).toMatchObject({
      amounts: [{ quantity: { value: guardedAmount, unit: "tab" } }],
      predicate: { kind: "measurement", name, operation: "gt", value }
    });
    for (const reading of [value, value + 1]) {
      const due = nextDueDoses(dosage, {
        orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
        timeZone: "UTC", eventClock: { NOON: "12:00" },
        evaluateCondition: condition => evaluateMedicationCondition(condition, { [name]: reading })
      });
      expect(due[0]).toContain("T" + hour + ":00");
      expect(due.some(dose => dose.includes("T12:00"))).toBe(reading > value);
    }
  }
});
