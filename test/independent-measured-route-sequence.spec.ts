import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("retains each authored route, quantity and time in a separately measured sequence", () => {
  const points = Array.from({ length: 8 }, (_, i) => {
    const amount = i % 3 + 1, hour = i + 1;
    return { amount, clock: String(hour).padStart(2, "0") + ":00:00",
      text: "take " + amount + " tablet" + (amount > 1 ? "s" : "") + " by mouth at " + hour + " am" };
  });
  const parsed = parseSig(points.map(x => x.text).join(" then ") + ".", { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(s => s.administrations);
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.route?.coding?.[0]?.code, m.schedule?.recurrence?.clocks]))
      .toEqual(points.map(point => [point.amount, "26643006", [point.clock]]));
  }
});
