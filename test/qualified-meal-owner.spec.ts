import { expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse,
  nextDueDoses, parseSig, projectCanonicalCourse
} from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

it("keeps the daily schedule when an authored meal and a registered meal condition share an action", () => {
  const source = "Take 1 tablet before a heavy meal and after a light meal daily";
  const parsed = parseSig(source), original = JSON.stringify(parsed);
  const timing = {
    orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
    frequencyDefaults: { byCode: { QD: ["08:00"] }, byFrequency: { "freq:1/d": ["08:00"] } }
  };
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const saved = JSON.stringify(input), course = importCanonicalCourse(input);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(members[0].schedule?.recurrence?.anchors).toBeUndefined();
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0].timing?.repeat?.when).toBeUndefined();
    const frames = [parseInstructionGraphExtension(rows[0].extension),
      ...(rows[0].additionalInstruction ?? []).map(instruction => parseInstructionGraphExtension(instruction.extension))]
      .flatMap(graph => graph?.actions ?? []);
    expect(frames.flatMap(frame => frame.args)).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: AdviceArgumentRole.Time, text: "before a heavy meal", authoredPhrase: true }),
      expect.objectContaining({ role: AdviceArgumentRole.MealState, relation: "after" })
    ]));
    for (const locale of ["en", "th"] as const)
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase()
        .split("before a heavy meal")).toHaveLength(2);
    expect(nextDueDoses(input, { ...timing, limit: 2 })).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...timing, durationValue: 2, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2, unit: "tab" });
    expect(course.instruction).toBe(source);
    expect(JSON.stringify(input)).toBe(saved);
  }
  expect(JSON.stringify(parsed)).toBe(original);
});

it("does not drop a dose between two distinct uncoded Event qualifiers", () => {
  const p = parseSig("Take 2 tablets before a heavy meal and after the staff meal daily");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages.flatMap(s => s.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(rows[0].schedule?.recurrence?.anchors).toBeUndefined();
    expect(rows[0].additionalInstructions?.map(row => row.text)).toEqual(["before a heavy meal", "after the staff meal"]);
  }
});
