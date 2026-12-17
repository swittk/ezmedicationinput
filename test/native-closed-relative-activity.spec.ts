import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it.each([
  ["Take 1 tablet 30 minutes after taking the medication", 1, "tab", "after", "offset"],
  ["Take 1 tablet at least 30 minutes before taking the medication", 1, "tab", "before", "offsetMin"],
  ["Drink 150 mL water within 30 minutes after taking the medication", 150, "mL", "after", "offsetMax"],
  ["Drink 150 mL water 30 minutes after exercise", 150, "mL", "after", "offset"]
] as const)("preserves a closed measured temporal relation in %s", (source, amount, unit, relation, field) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(projection)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: amount, unit });
    expect(members[0].schedule?.recurrence?.activityTiming).toEqual([
      expect.objectContaining({ relation, [field]: 30 })
    ]);
  }
});

it("keeps a measured advice Amount and its authored activity without creating a second medication dose", () => {
  const parsed = parseSig("Take 1 tablet daily; drink 150 mL water after taking the medication");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(projection)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    const action = members[0].syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "drink");
    expect(action?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "amount", quantity: expect.objectContaining({ value: 150, unit: "mL" }) }),
      expect.objectContaining({ role: "activity", relation: "after", text: "taking the medication" })
    ]));
  }
});

it.each([
  ["Inject 3 mL once after exercise", 3],
  ["Drink 150 mL water after exercise", 150],
  ["Drink 150 mL water daily after exercise", 150]
] as const)("retains an independent Amount and typed Activity without using unrelated rounds in %s", (tail, amount) => {
  const parsed = parseSig("Take 1 tablet at 08:00; " + tail);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const start = "2027-01-01T00:00:00Z";
  for (const projection of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(projection));
    const members = importCanonicalCourse(wire).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, amount]);
    expect(members[1].schedule?.recurrence?.activityTiming).toEqual([
      expect.objectContaining({ relation: "after", activity: expect.objectContaining({ text: "exercise" }) })
    ]);
    expect(nextDueDoses(wire, { from: start, orderedAt: start, timeZone: "UTC", limit: 2,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } })).toEqual([
      "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
    ]);
  }
});
