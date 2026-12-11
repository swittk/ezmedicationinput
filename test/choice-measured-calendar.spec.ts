import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";
import { FhirPeriodUnit } from "../src/types";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day
};

it.each([
  ["Do not take 1 tablet on Friday take 1 tablet daily at bedtime or 2 tablets daily at bedtime.", 6, 14],
  ["Do not take 2 tablets on Friday take 1 tablet daily at bedtime or 2 tablets daily at bedtime.", 7, 12],
  ["Never take 1 tablet on Friday take 1 tablet daily at bedtime or 2 tablets daily at bedtime.", 6, 14],
  ["Take 1 tablet daily at bedtime or 2 tablets daily at bedtime. Do not take 2 tablets on Friday.", 7, 12],
  ["Take 1 tablet daily at bedtime or 2 tablets daily at bedtime. Hold 1 tablet on Friday.", 6, 14],
  ["Do not take 3 tablets on Friday. Take 1 tablet daily at bedtime or 2 tablets daily at bedtime.", 7, 14],
  ["Do not take on Friday. Take 1 tablet daily at bedtime or 2 tablets daily at bedtime.", 6, 12]
] as const)("binds the calendar restriction to the selected amount in %s", (source, first, second) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...week, dosage }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of members.entries()) {
      const choice = member.choice!, total = index ? second : first;
      const options = { ...week, eventClock: { HS: "21:35" },
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(calculateTotalUnits({ ...options, dosage }).totalUnits).toBe(total);
      const days = ["04", "05", "06", "07", "08", "09", "10"].filter(d => total === 7 || total === 14 || d !== "08");
      expect(nextDueDoses(dosage, { ...options, limit: days.length }))
        .toEqual(days.map(d => `2027-01-${d}T21:35:00+00:00`));
    }
    if (first !== 6 || second !== 12) {
      const warnings = members.flatMap(m => m.syntax?.instructionGraph?.actions ?? [])
        .filter(a => a.polarity === "negate" || a.predicate.semanticClass === "withhold-administration");
      expect(warnings).toHaveLength(1);
    }
  }
});
