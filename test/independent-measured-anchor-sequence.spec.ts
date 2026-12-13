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
