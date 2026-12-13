import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, importCanonicalCourse,
  nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

it.each(["08:00 and 18:00", "17:00 and 08:00"])(
  "requires allocation for the unmatched clock in a right-eye hold at %s",
  times => {
    const source = "instill 1 drop in both eyes at 06:00 or instill 2 drops in both eyes at 07:00 and " +
      "instill 3 drops in both eyes at 08:00; if eye pain, omit the right eye at " + times + ".";
    const parsed = parseSig(source, { locale: "en" });
    const from = "2027-01-04T00:00:00Z";
    for (const input of [{ dosage: parsed.meta.canonical.course! }, { dosage: structuredClone(toFhirR5Dosages(parsed.fhirNext)) },
      { dosage: structuredClone(parsed.fhirNext) }]) {
      const { dosage } = input;
      const members = importCanonicalCourse(dosage).stages[0].administrations;
      const right = members[5];
      expect(right.predicate).toMatchObject({ kind: "not", condition: { name: "eye pain" } });
      expect(right.conditionAllocationUnresolved).toBe(true);
      expect(right.conditionTarget?.timeOfDay).toEqual(times.split(" and ").map(time => time + ":00"));
      for (const index of [0, 2]) {
        const choice = members[index].choice!;
        const query = {
          from, orderedAt: from, timeZone: "UTC", durationValue: 1, durationUnit: FhirPeriodUnit.Day,
          alternativeChoices: { [choice.groupId]: choice.branchId }
        };
        const withPain = (pain: boolean) => (term: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(term, { "eye pain": pain });
        const early = index === 0 ? "2027-01-04T06:00:00+00:00" : "2027-01-04T07:00:00+00:00";
        expect(nextDueDoses(dosage, { ...query, limit: 3, evaluateCondition: withPain(true) }))
          .toEqual([early, early, "2027-01-04T08:00:00+00:00"]);
        expect(calculateTotalUnits({ ...query, ...input, evaluateCondition: withPain(false) }).totalUnits)
          .toBe(index === 0 ? 8 : 10);
        expect(() => calculateTotalUnits({ ...query, ...input, evaluateCondition: withPain(true) }))
          .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    }
  }
);
