import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function parsedCourses(parsed: ReturnType<typeof parseSig>) {
  return [
    parsed.meta.canonical.course!,
    parsed.fhir,
    parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)
  ].map(wire => importCanonicalCourse(JSON.parse(JSON.stringify(wire))));
}

function timing(administration: ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"][number]) {
  const recurrence = administration.schedule?.recurrence;
  const values: Record<string, unknown> = {
    amount: administration.amounts?.[0]?.quantity?.value,
    frequency: recurrence?.frequency,
    period: recurrence?.period,
    periodUnit: recurrence?.periodUnit,
    anchors: recurrence?.anchors,
    clocks: recurrence?.clocks,
    dayOfWeek: recurrence?.dayOfWeek,
    course: recurrence?.courseLength?.value
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) =>
    value !== undefined && !(Array.isArray(value) && value.length === 0)));
}

it.each([
  ["Take 1 tablet twice daily and 1 tablet at night.",
    [{ amount: 1, frequency: 2, period: 1, periodUnit: "d" }, { amount: 1, anchors: ["NIGHT"] }]],
  ["Take 1 tablet daily and 1 tablet at night.",
    [{ amount: 1, frequency: 1, period: 1, periodUnit: "d" }, { amount: 1, anchors: ["NIGHT"] }]],
  ["Take 1 tablet daily and 1 tablet at 8 pm.",
    [{ amount: 1, frequency: 1, period: 1, periodUnit: "d" }, { amount: 1, clocks: ["20:00:00"] }]]
] as const)("keeps each coordinated member's own cadence separate from the adjacent time across repeats: %s",
  (sentence, pair) => {
    for (const count of [1, 2, 4]) {
      const parsed = parseSig(Array<string>(count).fill(sentence).join(" "));
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const course of parsedCourses(parsed)) {
        expect(course.stages).toHaveLength(1);
        const members = course.stages[0].administrations;
        expect(members).toHaveLength(2 * count);
        expect(members.map(timing)).toEqual(
          Array.from({ length: count }, () => pair.map(row => ({ ...row }))).flat());
      }
    }
  });

it.each([
  ["Take 1 tablet at night and 2 tablets twice daily.", [
    { amount: 1, anchors: ["NIGHT"] },
    { amount: 2, frequency: 2, period: 1, periodUnit: "d" }
  ]],
  ["Take 1 tablet in the morning and 2 tablets twice daily.", [
    { amount: 1, anchors: ["MORN"] },
    { amount: 2, frequency: 2, period: 1, periodUnit: "d" }
  ]],
  ["Take 1 tablet at night and 2 tablets twice daily for 3 days.", [
    { amount: 1, anchors: ["NIGHT"], course: 3 },
    { amount: 2, frequency: 2, period: 1, periodUnit: "d", course: 3 }
  ]]
] as const)("keeps a later cadence with its own recipient instead of an earlier anchored administration: %s",
  (sentence, expected) => {
    const parsed = parseSig(sentence);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const course of parsedCourses(parsed)) {
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations.map(timing)).toEqual(expected.map(row => ({ ...row })));
    }
  });

it.each([
  ["Take 1 tablet and 2 tablets at night.", [
    { amount: 1, anchors: ["NIGHT"] },
    { amount: 2, anchors: ["NIGHT"] }
  ]],
  ["Take 1 tablet and 2 tablets twice daily.", [
    { amount: 1, frequency: 2, period: 1, periodUnit: "d" },
    { amount: 2, frequency: 2, period: 1, periodUnit: "d" }
  ]]
] as const)("still shares an adjacent time when the earlier recipient has no local timing: %s",
  (sentence, expected) => {
    for (const count of [1, 2]) {
      const parsed = parseSig(Array<string>(count).fill(sentence).join(" "));
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const course of parsedCourses(parsed)) {
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations.map(timing)).toEqual(
          Array.from({ length: count }, () => expected.map(row => ({ ...row }))).flat());
      }
    }
  });

it("preserves a shared course on distinct anchored administrations", () => {
  const parsed = parseSig("Take 1 tablet in the morning and 2 tablets in the evening for 3 days.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const course of parsedCourses(parsed)) {
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations.map(timing)).toEqual([
      { amount: 1, anchors: ["MORN"], course: 3 },
      { amount: 2, anchors: ["EVE"], course: 3 }
    ]);
  }
});

it("preserves distinct cadences and weekday controls", () => {
  const cadences = parseSig(
    "Take 1 tablet twice daily and 2 tablets daily. Take 1 tablet twice daily and 2 tablets daily.");
  expect(cadences.meta.leftoverText).toBeFalsy();
  for (const course of parsedCourses(cadences)) {
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations.map(timing)).toEqual([
      { amount: 1, frequency: 2, period: 1, periodUnit: "d" },
      { amount: 2, frequency: 1, period: 1, periodUnit: "d" },
      { amount: 1, frequency: 2, period: 1, periodUnit: "d" },
      { amount: 2, frequency: 1, period: 1, periodUnit: "d" }
    ]);
  }
  const weekday = parseSig("Take 1 tablet twice daily and 2 tablets on Monday.");
  expect(weekday.meta.leftoverText).toBeFalsy();
  for (const course of parsedCourses(weekday)) {
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations.map(timing)).toEqual([
      { amount: 1, frequency: 2, period: 1, periodUnit: "d" },
      { amount: 2, dayOfWeek: ["mon"], period: 1, periodUnit: "wk" }
    ]);
  }
});

it.each([
  ["Take 1 tablet twice daily or 2 tablets at night.",
    [{ amount: 1, frequency: 2, period: 1, periodUnit: "d" }, { amount: 2, anchors: ["NIGHT"] }]],
  ["Take 1 tablet on Monday or 2 tablets on Tuesday.",
    [{ amount: 1, dayOfWeek: ["mon"], period: 1, periodUnit: "wk" },
      { amount: 2, dayOfWeek: ["tue"], period: 1, periodUnit: "wk" }]]
] as const)("keeps conjunction versus choice alternatives distinct: %s", (sentence, expected) => {
  const parsed = parseSig(sentence);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const course of parsedCourses(parsed)) {
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members.map(timing)).toEqual(expected.map(row => ({ ...row })));
    const [first, second] = members.map(member => member.choice);
    expect(first?.groupId).toBeTruthy();
    expect(second?.groupId).toBe(first?.groupId);
    expect(second?.branchId).not.toBe(first?.branchId);
  }
});
