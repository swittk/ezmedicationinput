import { describe, expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, toFhirR5Dosages
} from "../src/index";

describe("Guards selecting a closed withholding action", () => {
  // Keep the two authored conditions together before complementing the
  // prohibition. Two independent prohibitions instead each take effect alone.
  it.each([
    ["When dizzy do not take if pregnant", [0, 2, 2, 2]],
    ["If pregnant do not take when dizzy", [0, 2, 2, 2]],
    ["When dizzy do not take unless pregnant", [2, 0, 2, 2]],
    ["Do not take when dizzy or if pregnant", [0, 0, 0, 2]],
    ["When dizzy do not take; do not take if pregnant", [0, 0, 0, 2]]
  ] as const)("resolves both observed states for %s", (warning, counts) => {
    const parsed = parseSig("Take 1 tablet every morning. " + warning);
    const query = { from: "2026-11-01T00:00:00Z", orderedAt: "2026-11-01T00:00:00Z",
      timeZone: "UTC", limit: 2, durationValue: 2, durationUnit: "d" as const };
    for (const projection of [parsed.meta.canonical.course!,
      toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(projection));
      const before = JSON.stringify(input);
      const administration = importCanonicalCourse(input).stages[0].administrations[0];
      expect(administration.asNeeded).not.toBe(true);
      let index = 0;
      for (const dizzy of [true, false]) for (const pregnant of [true, false]) {
        const expected = counts[index++];
        const evaluateCondition = (value: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(value, { dizzy, pregnant });
        expect(evaluateCondition(administration.predicate!)).toBe(expected > 0);
        expect(nextDueDosesDetailed(input, { ...query, evaluateCondition })).toHaveLength(expected);
        expect(calculateTotalUnits({ ...query, dosage: input, evaluateCondition }).totalUnits).toBe(expected);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
