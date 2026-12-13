import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("keeps the independently authored Event anchors and quantities in a measured sequence", () => {
  const anchors = [["in the morning", "MORN"], ["at noon", "NOON"],
    ["in the evening", "EVE"], ["at bedtime", "HS"]] as const;
  const steps = Array.from({ length: 8 }, (_, i) => {
    const amount = i % 3 + 1;
    return { amount, when: anchors[i % anchors.length][1],
      text: "take " + amount + " tablet" + (amount > 1 ? "s " : " ") + anchors[i % anchors.length][0] };
  });
  const parse = parseSig(steps.map(s => s.text).join(" then ") + ".", { locale: "en" });
  expect(parse.meta.leftoverText).toBeUndefined();
  for (const wire of [parse.meta.canonical.course!, parse.fhir, parse.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const administrations = course.stages.flatMap(stage => stage.administrations);
    expect(administrations.map(a => [a.amounts?.[0]?.quantity?.value, a.schedule?.recurrence?.anchors]))
      .toEqual(steps.map(s => [s.amount, [s.when]]));
    for (const a of administrations) {
      expect(a.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(a.asNeeded).toBeFalsy();
    }
  }
});

it("keeps the recurrence, anchor and duration together on each measured phase", () => {
  const source = "Take 1 tablet every morning for 2 days then Take 2 tablets each evening for 3 days " +
    "then Take 3 tablets each morning for 4 days then Take 1 tablet every evening for 2 days.";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.warnings).toEqual([]);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages.map(stage => stage.administrations.map(m => {
      const r = m.schedule?.recurrence;
      return [m.amounts?.[0]?.quantity?.value, r?.anchors, r?.period, r?.periodUnit, r?.courseLength?.value];
    }))).toEqual([
      [[1, ["MORN"], 1, "d", 2]], [[2, ["EVE"], 1, "d", 3]],
      [[3, ["MORN"], 1, "d", 4]], [[1, ["EVE"], 1, "d", 2]]
    ]);
  }
});
