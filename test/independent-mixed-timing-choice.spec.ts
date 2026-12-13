import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("does not flatten an authored timing conjunction into pick-one positions in an exclusive choice", () => {
  const source = "take 1 tablet in the morning and at noon or at bedtime for 2 days then " +
    "take 2 tablets at 7 am or at 8 pm and at 10 pm for 3 days.";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.warnings).toEqual([]);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages.map(stage => stage.administrations.map(m => [
      m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.courseLength?.value,
      m.schedule?.recurrence?.anchors ?? m.schedule?.recurrence?.clocks
    ]))).toEqual([
      [[1, 2, ["MORN", "NOON"]], [1, 2, ["HS"]]],
      [[2, 3, ["07:00:00"]], [2, 3, ["20:00:00", "22:00:00"]]]
    ]);
    const groups = course.stages.map(stage => {
      const [first, second] = stage.administrations;
      expect(first.choice?.groupId).toBe(second.choice?.groupId);
      expect(first.choice?.branchId).not.toBe(second.choice?.branchId);
      return first.choice?.groupId;
    });
    expect(new Set(groups).size).toBe(2);
  }
});
