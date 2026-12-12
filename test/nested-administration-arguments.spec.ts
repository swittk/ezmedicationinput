import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function choices(source: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course),
    toFhirR5Dosages(p.fhirNext)].map(input => {
    const dosage = JSON.parse(JSON.stringify(input));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const members = stages[0].administrations;
    expect(new Set(members.map(m => m.choice!.groupId)).size).toBe(1);
    expect(new Set(members.map(m => m.choice!.branchId)).size).toBe(members.length);
    return { dosage, members };
  });
}

it("retains a measured Activity and its owner when another option selects a daypart", () => {
  const source = "Apply 1 g to the left arm 30 minutes before use or apply 2 g to the right arm after use " +
    "or apply 1 g to the scalp every morning; Do not swallow.";
  for (const { members } of choices(source)) {
    expect(members.map(m => [m.target?.text, m.amounts?.[0].quantity?.value, m.schedule?.recurrence?.anchors,
      m.schedule?.recurrence?.activityTiming?.map(t => [t.relation, t.activity.text, t.offset])])).toEqual([
      ["left arm", 1, undefined, [["before", "use", 30]]],
      ["right arm", 2, undefined, [["after", "use", undefined]]],
      ["scalp", 1, ["MORN"], undefined]
    ]);
  }
});

it("keeps the selected activities on distinct Thai eye alternatives", () => {
  for (const { members } of choices("หยอดตาซ้าย 1 หยดก่อนใช้ หรือ หยอดตาขวา 2 หยดหลังใช้")) {
    expect(members.map(m => [m.target?.text, m.amounts?.[0].quantity?.value,
      m.schedule?.recurrence?.activityTiming?.map(t => [t.relation, t.activity.text])])).toEqual([
      ["left eye", 1, [["before", "use"]]], ["right eye", 2, [["after", "use"]]]
    ]);
  }
});

it("keeps each weekday list within its own dosage and time alternative", () => {
  const source = "Take 1 tablet every morning on Monday and Wednesday and Friday or 1 tablet at noon " +
    "on Tuesday and Thursday or 2 tablets every evening on Saturday and Sunday for 2 weeks";
  const start = "2027-01-04T00:00:00Z";
  for (const { members, dosage } of choices(source)) {
    expect(members.map(m => [m.amounts?.[0].quantity?.value, m.schedule?.recurrence?.anchors,
      m.schedule?.recurrence?.dayOfWeek, m.schedule?.recurrence?.courseLength?.value])).toEqual([
      [1, ["MORN"], ["mon", "wed", "fri"], 2], [1, ["NOON"], ["tue", "thu"], 2], [2, ["EVE"], ["sat", "sun"], 2]
    ]);
    for (const [i, m] of members.entries()) {
      const query = {
        from: start, orderedAt: start, timeZone: "UTC", limit: 12,
        eventClock: { MORN: "08:00", NOON: "12:00", EVE: "18:00" },
        alternativeChoices: { [m.choice!.groupId]: m.choice!.branchId }
      };
      expect(nextDueDoses(dosage, query)).toHaveLength([6, 4, 4][i]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe([6, 4, 8][i]);
    }
  }
});
