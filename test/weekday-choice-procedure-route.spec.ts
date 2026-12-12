import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const week = {
  from: start, orderedAt: start, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  limit: 60, eventClock: { MORN: "07:15", HS: "21:45" }
};

it.each(["1 tablet", "1 tablet by mouth", "1 tablet orally"])(
  "keeps the selected oral route and amount on both weekday branches after a local indication with %s", phrase => {
    const source = "Rub into the scalp, then rinse the scalp once daily as needed. Take " + phrase +
      " in the morning and at bedtime on Thursdays or Tuesdays, hold the bedtime dose on Tuesday.";
    const parsed = parseSig(source);
    for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const input = JSON.parse(JSON.stringify(view));
      const { stages } = importCanonicalCourse(input);
      expect(stages).toHaveLength(1);
      const [local, ...rows] = stages[0].administrations;
      expect(local.asNeeded).toBe(true);
      expect(local.choice).toBeUndefined();
      expect(local.syntax?.site?.text).toBe("scalp");
      expect(local.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["rub", "rinse"]);
      expect(rows).toHaveLength(3);
      const group = rows[0].choice!.groupId;
      const branches = new Set<string>();
      for (const row of rows) {
        expect(row.choice?.groupId).toBe(group);
        branches.add(row.choice!.branchId);
        expect(row.target).toBeUndefined();
        expect(row.route?.coding).toContainEqual(expect.objectContaining({ code: "26643006" }));
        expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(row.asNeeded).toBeFalsy();
      }
      const results: string[][] = [];
      for (const branch of branches) {
        const options = { ...week, alternativeChoices: { [group]: branch } };
        const points = nextDueDosesDetailed(input, options);
        results.push(points.filter(p => p.time < "2027-01-11" && !p.asNeeded).map(p => p.time.slice(8, 16)));
      }
      expect(results).toEqual([["07T07:15", "07T21:45"], ["05T07:15"]]);
    }
  }
);

it("does not introduce an extra timed medication for a preparation without a dose or cadence", () => {
  const parsed = parseSig("Wash hands. Take 1 tablet in the morning and at bedtime on Tuesdays or Thursdays, hold the morning dose on Tuesday.");
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    const group = rows[0].choice!.groupId;
    const totals = [];
    for (const branch of new Set(rows.map(row => row.choice!.branchId))) {
      totals.push(calculateTotalUnits({ ...week, dosage, alternativeChoices: { [group]: branch } }).totalUnits);
    }
    expect(totals).toEqual([1, 2]);
  }
});
