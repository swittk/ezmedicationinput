import { expect, it } from "vitest";
import { calculateTotalUnits, importCanonicalCourse, nextDueDoses, parseSig } from "../src/index";
import { FhirPeriodUnit } from "../src/types";

const week = {
  orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day
};

it.each([
  ["Do not ever take 1 tablet on Monday then take 2 tablets daily.", 14],
  ["Do not ever take 1 tablet on Monday and take 2 tablets daily.", 14],
  ["Do not take 1 tablet on Monday and take 2 tablets daily.", 14],
  ["Never take 1 tablet on Monday then take 2 tablets daily.", 14],
  ["Do not use 1 drop on Monday and take 2 tablets daily.", 14],
  ["Do not take 2 tablets on Monday then take 2 tablets daily.", 12],
  ["Do not take on Monday and take 2 tablets daily.", 12]
] as const)("retains the calendar prohibition across a command link in %s", (source, total) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(calculateTotalUnits({ ...week, dosage }).totalUnits).toBe(total);
    const dates = ["04", "05", "06", "07", "08", "09", "10"].filter(d => total === 14 || d !== "04");
    expect(nextDueDoses(dosage, { ...week, limit: dates.length }).map(d => d.slice(8, 10))).toEqual(dates);
    if (total === 14) expect(members[0].syntax?.instructionGraph?.actions)
      .toContainEqual(expect.objectContaining({ polarity: "negate", span: expect.objectContaining({ start: 0 }) }));
  }
});

it.each(["Take 1 tablet on Monday and take 2 tablets daily.", "Take 1 tablet on Monday then take 2 tablets daily."])(
  "keeps the two affirmative commands in %s", source => {
    const parsed = parseSig(source);
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const members = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
      expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    }
  });
