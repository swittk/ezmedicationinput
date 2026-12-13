import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

function authoredStep(index: number, hour: number) {
  const count = index % 3 + 1;
  return { source: "take " + count + " tablet" + (count === 1 ? "" : "s") + " at " + hour + " am", count,
    clock: String(hour % 12).padStart(2, "0") + ":00:00" };
}

it.each([[8, 1], [12, 1], [10, 10]])("keeps %i measured commands and their clocks in source order, starting at %i am", (n, first) => {
  const expected = Array.from({ length: n }, (_, i) => authoredStep(i, (first + i - 1) % 12 + 1));
  const parsed = parseSig(expected.map(item => item.source).join(" then ") + ".", { locale: "en" });
  expect(parsed.warnings).toEqual([]);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const administrations = course.stages.flatMap(stage => stage.administrations);
    expect(administrations.map(a => [a.amounts?.[0]?.quantity?.value, a.schedule?.recurrence?.clocks]))
      .toEqual(expected.map(step => [step.count, [step.clock]]));
    // The native clock may roll over, but a point does not invent a
    // course length or cadence. All authored earlier amounts stay put.
    for (const item of administrations) {
      expect(item.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(item.asNeeded).toBeFalsy();
    }
  }
});
