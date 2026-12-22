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

it("inherits the morning amount on an alternative day before the next independently measured option", () => {
  const source = "Take 1 tablet every morning on Monday or Friday or 2 tablets every evening on Tuesday and Thursday " +
    "or 1 tablet at bedtime on Wednesday for 2 weeks";
  const start = "2027-01-04T00:00:00Z";
  for (const { members, dosage } of choices(source)) {
    expect(members.map(m => [m.amounts?.[0].quantity?.value, m.schedule?.recurrence?.anchors,
      m.schedule?.recurrence?.dayOfWeek, m.schedule?.recurrence?.courseLength?.value])).toEqual([
      [1, ["MORN"], ["mon"], 2], [1, ["MORN"], ["fri"], 2],
      [2, ["EVE"], ["tue", "thu"], 2], [1, ["HS"], ["wed"], 2]
    ]);
    for (const [i, m] of members.entries()) {
      const query = {
        from: start, orderedAt: start, timeZone: "UTC", limit: 12,
        eventClock: { MORN: "08:00", HS: "21:00", EVE: "18:00" },
        alternativeChoices: { [m.choice!.groupId]: m.choice!.branchId }
      };
      expect(nextDueDoses(dosage, query)).toHaveLength(i === 2 ? 4 : 2);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(i === 2 ? 8 : 2);
    }
  }
});

it("keeps an independently signed site marker on the local application", () => {
  const p = parseSig("Apply to the wound after use or apply to the scalp before use or apply to the arm at bedtime; Do not swallow");
  expect(p.meta.canonical.clauses[0].instructionGraph?.connectorSpans).toContainEqual({ start: 6, end: 8, text: "to" });
  const members = p.meta.canonical.course!.stages[0].administrations;
  expect(members.map(m => [m.target?.text, m.schedule?.recurrence?.activityTiming?.[0].relation,
    m.schedule?.recurrence?.anchors])).toEqual([
    ["wound", "after", undefined], ["scalp", "before", undefined], ["arm", undefined, ["HS"]]
  ]);
});

it("keeps each signed Site governor on its own option through canonical and wire output", () => {
  const source = "Apply to the wound after use or apply to the scalp before use or apply to the arm at bedtime; Do not swallow";
  for (const { members } of choices(source)) {
    expect(members.map(m => [m.target?.text, m.schedule?.recurrence?.activityTiming?.[0].relation,
      m.schedule?.recurrence?.anchors, m.syntax?.instructionGraph?.connectorSpans])).toEqual([
      ["wound", "after", undefined, [{ start: 6, end: 8, text: "to" }]],
      ["scalp", "before", undefined, [{ start: 38, end: 40, text: "to" }]],
      ["arm", undefined, ["HS"], [{ start: 71, end: 73, text: "to" }]]
    ]);
  }
});

it("keeps a marked prohibition outside three independently measured Thai alternatives", () => {
  const source = "ทาแผล 1 กรัมก่อนใช้ หรือทาหนังศีรษะ 2 กรัมหลังใช้ หรือทาแขน 1 กรัมตอนเช้า; ห้ามกลืน";
  const from = "2027-01-04T00:00:00Z";
  for (const { dosage, members } of choices(source)) {
    expect(members.map(member => [member.target?.text, member.amounts?.[0]?.quantity?.value,
      member.schedule?.recurrence?.activityTiming?.[0]?.relation, member.schedule?.recurrence?.anchors])).toEqual([
      ["wound", 1, "before", undefined], ["scalp", 2, "after", undefined], ["arm", 1, undefined, ["MORN"]]
    ]);
    for (const member of members) {
      expect(member.syntax?.instructionGraph?.actions).toContainEqual(expect.objectContaining({
        predicate: expect.objectContaining({ lemma: "swallow" }), polarity: "negate"
      }));
    }
    const query = { from, orderedAt: from, timeZone: "UTC", limit: 2, eventClock: { MORN: "08:00" } };
    expect(() => nextDueDoses(dosage, query)).toThrow(/alternative/i);
    const choice = members[2].choice!;
    expect(nextDueDoses(dosage, { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } }))
      .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
  }
});
