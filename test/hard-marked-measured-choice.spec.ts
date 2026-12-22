import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it("requires the original choice before scheduling either independently measured branch after a hard delimiter", () => {
  const parsed = parseSig("Take 3 tablets daily. Or if headache is severe, take 4 tablets daily.");
  expect(parsed.meta.leftoverText).toBeUndefined();
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    durationValue: 2, durationUnit: FhirPeriodUnit.Day, limit: 2,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const [standing, asNeeded, ...rest] = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rest).toEqual([]);
    expect([standing.amounts?.[0]?.quantity.value, asNeeded.amounts?.[0]?.quantity.value]).toEqual([3, 4]);
    expect([Boolean(standing.asNeeded), asNeeded.asNeeded]).toEqual([false, true]);
    expect(standing.choice?.groupId).toBe(asNeeded.choice?.groupId);
    expect(standing.choice?.branchId).not.toBe(asNeeded.choice?.branchId);
    expect(() => nextDueDoses(input, query)).toThrow(/alternativeChoices/u);
    expect(() => calculateTotalUnits({ ...query, dosage: input })).toThrow(/alternativeChoices/u);
    for (const [row, total, kind] of [[standing, 6, "scheduled"], [asNeeded, 8, "maximum"]] as const) {
      const selection = { ...query, alternativeChoices: { [row.choice!.groupId]: row.choice!.branchId } };
      expect(nextDueDoses(input, selection)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...selection, dosage: input })).toMatchObject({ totalUnits: total, quantityKind: kind });
    }
  }
});
