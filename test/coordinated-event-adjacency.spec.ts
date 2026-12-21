import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function courses(parsed: ReturnType<typeof parseSig>) {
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
    course: recurrence?.courseLength?.value
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) =>
    value !== undefined && !(Array.isArray(value) && value.length === 0)));
}

it.each([
  ["at night", "Take 1 tablet at night and 2 tablets twice daily.", ["NIGHT"], 2, [1, 2, 4]],
  ["in the morning", "Take 1 tablet in the morning and 2 tablets twice daily.", ["MORN"], 2, [1, 2, 4]],
  ["before breakfast", "Take 1 tablet before breakfast and 2 tablets twice daily.", ["ACM"], 2, [1, 2, 4]],
  ["at night daily", "Take 1 tablet at night and 2 tablets daily.", ["NIGHT"], 1, [1, 2, 4]],
  ["Thai bedtime", "รับประทาน 1 เม็ด ก่อนนอน และ 2 เม็ด วันละ 2 ครั้ง.", ["HS"], 2, [1, 2]]
] as const)("keeps an anchored first administration and its following cadence across repeated sentences: %s",
  (_name, sentence, anchors, frequency, counts) => {
    for (const count of counts) {
      const parsed = parseSig(Array<string>(count).fill(sentence).join(" "));
      expect(parsed.meta.leftoverText, sentence + " x" + count).toBeFalsy();
      for (const course of courses(parsed)) {
        expect(course.stages).toHaveLength(1);
        const members = course.stages[0].administrations;
        expect(members).toHaveLength(2 * count);
        for (let i = 0; i < count; i++) {
          expect(timing(members[2 * i]), "first member of sentence " + (i + 1))
            .toEqual({ amount: 1, anchors: [...anchors] });
          expect(timing(members[2 * i + 1]), "second member of sentence " + (i + 1))
            .toEqual({ amount: 2, frequency, period: 1, periodUnit: "d" });
        }
      }
    }
  });

it.each([
  ["shared course with distinct anchors",
    "Take 1 tablet in the morning and 2 tablets in the evening for 3 days.",
    [{ amount: 1, anchors: ["MORN"], course: 3 }, { amount: 2, anchors: ["EVE"], course: 3 }]],
  ["distinct direct clocks",
    "Take 1 tablet at 8 am and 2 tablets at 8 pm.",
    [{ amount: 1, clocks: ["08:00:00"] }, { amount: 2, clocks: ["20:00:00"] }]]
] as const)("preserves the contrasting event timing across repeated sentences: %s", (_name, sentence, pair) => {
  for (const count of [1, 2]) {
    const parsed = parseSig(Array<string>(count).fill(sentence).join(" "));
    expect(parsed.meta.leftoverText, sentence + " x" + count).toBeFalsy();
    for (const course of courses(parsed)) {
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations.map(timing)).toEqual(
        Array.from({ length: count }, () => pair.map(row => ({ ...row }))).flat());
    }
  }
});
