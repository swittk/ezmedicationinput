import { expect, it } from "vitest";
import {
  calculateTotalUnits, evaluateMedicationCondition, FhirPeriodUnit, getInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDoses,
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
  const from = "2027-01-04T00:00:00Z";
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input)), { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(m => [m.target?.text, !!m.choice, m.schedule?.recurrence?.courseLength?.value])).toEqual([
      ["wound", true, 2], ["scalp", true, 2], ["arm", false, 3], ["leg", false, 3]
    ]);
    for (let i = 0; i < 2; i++) {
      const choice = rows[i].choice!, localHour = i ? "12" : "08";
      const query = { orderedAt: from, from, timeZone: "UTC", limit: 12,
        alternativeChoices: { [choice.groupId]: choice.branchId },
        eventClock: { MORN: "08:00", NOON: "12:00", HS: "21:00", EVE: "18:00" } };
      expect(nextDueDoses(dosage, query).map(time => time.slice(8, 13))).toEqual([
        "04T" + localHour, "04T18", "04T21", "05T" + localHour, "05T18", "05T21", "06T18", "06T21"
      ]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(i ? 13 : 11);
    }
  }
});

it("does not move a conditional branch's own course to its unguarded alternative", () => {
  const result = parseSig("Take 1 tablet every morning or take 2 tablets if nauseated at noon for 2 days");
  for (const input of [result.meta.canonical.course, result.fhir, result.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages[0].administrations;
    expect(rows.map(row => [!!row.asNeeded, row.schedule?.recurrence?.courseLength?.value])).toEqual([
      [false, undefined], [true, 2]
    ]);
  }
});

it.each([" ", ", "])("preserves the independent bedtime dose after a weekday choice across %j", gap => {
  const source = "Take 2 tablets in the morning on Monday or take 1 tablet at noon on Wednesday" + gap +
    "take 1 tablet at bedtime on Friday (per chart). Hold the morning dose if dizzy.";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.meta.canonical.course?.instruction).toBe(source);
  const start = "2027-01-04T00:00:00Z";
  for (const input of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(m => [m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.dayOfWeek,
      m.schedule?.recurrence?.anchors, !!m.choice])).toEqual([
      [2, ["mon"], ["MORN"], true], [1, ["wed"], ["NOON"], true], [1, ["fri"], ["HS"], false]
    ]);
    expect(rows[0].choice!.groupId).toBe(rows[1].choice!.groupId);
    for (const i of [0, 1]) for (const dizzy of [false, true]) {
      const choice = rows[i].choice!;
      const query = {
        from: start, orderedAt: start, timeZone: "UTC", limit: 2,
        eventClock: { MORN: "08:00", NOON: "12:00", HS: "21:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId },
        evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { dizzy })
      };
      const friday = Date.UTC(2027, 0, 8, 21);
      expect(nextDueDoses(dosage, query).map(t => Date.parse(t))).toEqual(
        i ? [Date.UTC(2027, 0, 6, 12), friday] : dizzy ? [friday, Date.UTC(2027, 0, 15, 21)] :
          [Date.UTC(2027, 0, 4, 8), friday]);
      expect(calculateTotalUnits({ ...query, dosage, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(i ? 2 : dizzy ? 1 : 3);
    }
  }
});
