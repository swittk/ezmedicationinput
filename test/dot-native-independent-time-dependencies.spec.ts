import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig } from "../src";

it.each([
  "Take 1 tablet daily at 08:00 30 minutes after dialysis.",
  "Take 1 tablet daily 30 minutes after dialysis at 08:00."
])("retains independent clock and relative Activity on the same administration: %s", source => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const format of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(format)));
    expect(course.instruction).toBe(source);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence).toMatchObject({
      frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"],
      activityTiming: [{ relation: "after", offset: 30, activity: { text: "dialysis" } }]
    });
  }
});

it("the shared meal governor retains both authored dayparts", () => {
  const source = "กิน 1 เม็ด วันละ 2 ครั้ง หลังอาหารเช้า เย็น";
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const format of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(format)));
    expect(course.instruction).toBe(source);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence).toMatchObject({
      frequency: 2, period: 1, periodUnit: "d", anchors: ["PCM", "PCV"]
    });
  }
});

it.each([
  ["Take 1 tablet twice daily after breakfast and dinner", ["PCM", "PCV"]],
  ["Take 1 tablet twice daily after breakfast and after dinner", ["PCM", "PCV"]],
  ["Take 1 tablet twice daily after breakfast and before dinner", ["PCM", "ACV"]],
  ["Take 1 tablet twice daily after breakfast, dinner", ["PCM", "PCV"]]
] as const)("consumes the selected conjunction without discarding or changing an anchor: %s", (source, anchors) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const format of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(format)));
    expect(course.instruction).toBe(source);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].amounts[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", anchors });
  }
});

it("a registered Activity introduces a typed timing dependency, not a parser exception", () => {
  const source = "Take 1 tablet daily 25 minutes before physiowave";
  const options = { instructionConceptMap: {
    physiowave: { role: AdviceArgumentRole.Activity, code: "synthetic-pt", display: "physiowave" }
  } };
  for (const registered of [false, true]) {
    const parsed = parseSig(source, registered ? options : undefined);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const format of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(format)));
      const member = course.stages[0].administrations[0];
      expect(member.amounts[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      const timing = member.schedule?.recurrence;
      expect(timing?.frequency).toBe(1);
      if (registered) expect(timing?.activityTiming).toMatchObject([{
        relation: "before", offset: 25, activity: { coding: { code: "synthetic-pt" } }
      }]);
      else expect(timing?.activityTiming).toBeUndefined();
    }
  }
});

it.each([false, true])("keeps a medication occurrence cap separate from cadence and PRN: %s", prn => {
  const source = "1 tab po q4h" + (prn ? " prn pain" : "") + " max 3 doses daily";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const format of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(format)));
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(1);
    const member = course.stages[0].administrations[0];
    expect(member.amounts[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.asNeeded ?? false).toBe(prn);
    expect(member.schedule?.recurrence).toMatchObject({
      period: 4, periodUnit: "h", occurrenceCap: { max: 3, period: 1, periodUnit: "d" }
    });
  }
});
