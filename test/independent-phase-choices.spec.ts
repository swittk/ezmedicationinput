import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, getInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDoses,
  parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

function checkPhases() {
  const source = "Take 1 tablet every morning or take 2 tablets at noon for 2 days then " +
    "take 1 tablet at bedtime or take 2 tablets every evening for 3 days";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.meta.canonical.course?.instruction).toBe(source);
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([2, 2]);
    const members = stages[0].administrations.concat(stages[1].administrations);
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.anchors,
      m.schedule?.recurrence?.courseLength?.value])).toEqual([
      [1, ["MORN"], 2], [2, ["NOON"], 2], [1, ["HS"], 3], [2, ["EVE"], 3]
    ]);
    const choices = members.map(m => m.choice!);
    expect(choices[0].groupId).toBe(choices[1].groupId);
    expect(choices[2].groupId).toBe(choices[3].groupId);
    expect(choices[0].groupId).not.toBe(choices[2].groupId);
    const start = "2027-01-04T00:00:00Z";
    for (const i of [0, 1]) for (const j of [2, 3]) {
      const query = {
        orderedAt: start, from: start, timeZone: "UTC", limit: 10,
        eventClock: { MORN: "08:00", NOON: "12:00", HS: "21:00", EVE: "18:00" },
        alternativeChoices: { [choices[i].groupId]: choices[i].branchId, [choices[j].groupId]: choices[j].branchId }
      };
      const early = i === 0 ? 8 : 12, late = j === 2 ? 21 : 18;
      const expected = [early, early, late, late, late].map((hour, day) => Date.UTC(2027, 0, 4 + day, hour));
      expect(nextDueDoses(dosage, query).map(time => Date.parse(time))).toEqual(expected);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 5, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe((i === 0 ? 2 : 4) + (j === 2 ? 3 : 6));
    }
  }
}

it("selects each bounded phase independently through scheduling and supply", checkPhases);

it("keeps both choices while a registered Action callback observes constructions", () => {
  const original = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({
    ...original,
    applyPositiveModality(...args) { return original.applyPositiveModality(...args); }
  });
  try {
    checkPhases();
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps a following parallel pair of applications outside the preceding choice", () => {
  const parsed = parseSig("Apply 1 g to the wound every morning or apply 2 g to the scalp at noon for 2 days; " +
    "apply 1 g to the arm at bedtime and apply 2 g to the leg every evening for 3 days");
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations.map(m => [m.target?.text, !!m.choice,
      m.schedule?.recurrence?.courseLength?.value])).toEqual([
      ["wound", true, 2], ["scalp", true, 2], ["arm", false, 3], ["leg", false, 3]
    ]);
  }
});
