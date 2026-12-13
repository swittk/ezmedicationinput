import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2026-12-05T00:00:00Z";
const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 3,
  eventClock: { MORN: "08:00", HS: "22:00" }, durationValue: 2, durationUnit: FhirPeriodUnit.Day };

it.each([
  ["Take 1 tablet in the morning except Saturday or at bedtime except Sunday for 2 days", "22:00", false],
  ["Take 1 tablet BID in the morning except Saturday or at bedtime except Sunday for 2 days", "22:00", true],
  ["Dissolve 1 tablet in water and drink in the morning except Saturday or at bedtime except Sunday for 2 days", "22:00", false],
  ["Dissolve 1 tablet in water and drink at 08:00 except on Saturday or at 18:30 except on Sunday for 2 days", "18:30", false],
  ["รับประทาน 1 เม็ด เวลา 08:00 น. ยกเว้นวันเสาร์ หรือเวลา 18:30 น. ยกเว้นวันอาทิตย์ เป็นเวลา 2 วัน", "18:30", false]
] as const)("preserves both alternatives and their own weekday exclusions in %s", (source, evening, counted) => {
  const p = parseSig(source);
  for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const input = structuredClone(view);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(2);
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
    expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
    expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
    expect(() => calculateTotalUnits({ ...query, dosage: input }))
      .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
    for (const [index, member] of members.entries()) {
      const choice = member.choice!;
      const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDoses(input, options)).toEqual([
        index ? "2026-12-05T" + evening + ":00+00:00" : "2026-12-06T08:00:00+00:00"
      ]);
      const total = () => calculateTotalUnits({ ...options, dosage: input });
      if (counted && !index) expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
      else expect(total().totalUnits).toBe(1);
    }
  }
});

it("retains the inner time choice when a later alternative borrows the second amount", () => {
  const result = parseSig("Take 1 tablet at 08:00 or at 10:00 and take 2 tablets at 15:00 or at 20:00.");
  const dosage = JSON.parse(JSON.stringify(result.fhirNext));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  const outer = rows[0].choice!, inner = rows[1].choice!.nested!;
  const due = (alternativeChoices: Record<string, string>) =>
    nextDueDoses(dosage, { ...query, alternativeChoices })
      .filter(time => time.startsWith("2026-12-05")).map(time => time.slice(11, 16));
  expect(due({ [outer.groupId]: outer.branchId, [inner.groupId]: inner.branchId })).toEqual(["10:00", "15:00"]);
  expect(due({ [outer.groupId]: rows[3].choice!.branchId })).toEqual(["20:00"]);
});

it("keeps the last two clocks paired with their own amount after a separate measured choice", () => {
  const parsed = parseSig("Take 1 tablet at 08:00 or take 2 tablets at 12:00 and take 3 tablets at 14:00 or at 19:00.");
  const dosage = JSON.parse(JSON.stringify(parsed.fhirNext));
  const rows = importCanonicalCourse(dosage).stages[0].administrations;
  const schedules = [0, 1].flatMap(i => [2, 3].map(j => {
    const first = rows[i].choice!, second = rows[j].choice!;
    const alternativeChoices = { [first.groupId]: first.branchId, [second.groupId]: second.branchId };
    const times = nextDueDoses(dosage, { ...query, alternativeChoices })
      .filter(t => t.startsWith("2026-12-05")).map(t => t.slice(11, 16));
    const { totalUnits } = calculateTotalUnits({ dosage, ...query, alternativeChoices });
    return [times, totalUnits];
  }));
  expect(schedules).toEqual([
    [["08:00", "14:00"], 8], [["08:00", "19:00"], 8],
    [["12:00", "14:00"], 10], [["12:00", "19:00"], 10]
  ]);
});
