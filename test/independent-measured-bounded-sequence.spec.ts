import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig } from "../src";

it("keeps each local quantity, clock and course bound across an authored phase change", () => {
  const points = Array.from({ length: 8 }, (_, i) => {
    const amount = i % 3 + 1, hour = i + 1;
    const clock = String(hour).padStart(2, "0") + ":00:00";
    return { amount, clock, text: "take " + amount + " tablet" + (amount > 1 ? "s" : "") +
      " at " + hour + " am for 2 days" };
  });
  const source = points.map(point => point.text).join(" then ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.warnings).toEqual([]);
  const due = points.flatMap((point, i) => [i * 2 + 1, i * 2 + 2]
    .map(day => "2027-01-" + String(day).padStart(2, "0") + "T" + point.clock + "+00:00"));
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire));
    const course = importCanonicalCourse(copy);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.clocks,
      m.schedule?.recurrence?.courseLength?.value]))
      .toEqual(points.map(p => [p.amount, [p.clock], 2]));
    expect(nextDueDoses(copy, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 20 })).toEqual(due);
  }
});
