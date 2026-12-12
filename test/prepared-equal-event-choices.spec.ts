import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day,
  eventClock: { NOON: "12:00" } };

it.each([
  ["Dissolve 1 tablet in water and drink", "at noon", "12:00", "", 1],
  ["Mix 1 packet with water, then drink", "at 08:00", "08:00", " as needed for pain", 1],
  ["Pour 2 mL into the palm and rub into the scalp", "at noon", "12:00", " as needed for pain", 2],
] as const)("keeps a separate branch for each weekday after %s", (head, event, time, suffix, units) => {
  const result = parseSig(head + " " + event + " on Monday or " + event + " on Friday" + suffix + ".");
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...week, dosage }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [i, row] of rows.entries()) {
      const choice = row.choice!;
      expect(!!row.asNeeded).toBe(!!suffix);
      expect(row.syntax!.instructionGraph!.primaryOwnership).toMatchObject({
        dose: { actionIndex: 0 }, administrationActionIndex: 1
      });
      const options = { ...week, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(units);
      expect(nextDueDoses(dosage, { ...options, limit: 1 })).toEqual([
        "2027-01-" + (i ? "08" : "04") + "T" + time + ":00+00:00"
      ]);
    }
  }
});

it("retains both occurrences under a shared conjunctive schedule", () => {
  const dosage = parseSig("Dissolve 1 tablet in water and drink at noon on Monday and at noon on Friday.").fhirNext;
  expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(2);
  expect(nextDueDoses(dosage, { ...week, limit: 2 })).toEqual([
    "2027-01-04T12:00:00+00:00", "2027-01-08T12:00:00+00:00"
  ]);
});
