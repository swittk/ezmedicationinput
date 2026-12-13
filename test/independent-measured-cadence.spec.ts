import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("retains independent frequencies, intervals, quantities and bounds across sequence links", () => {
  const phases = [
    { amount: 1, cadence: "once daily", frequency: 1, period: 1, unit: "d", days: 2 },
    { amount: 2, cadence: "twice daily", frequency: 2, period: 1, unit: "d", days: 3 },
    { amount: 3, cadence: "every 8 hours", period: 8, unit: "h", days: 4 },
  ];
  const source = [...phases, ...phases].map(p =>
    "take " + p.amount + " tablet" + (p.amount > 1 ? "s" : "") + " " + p.cadence +
      " for " + p.days + " days").join(" then ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.warnings).toEqual([]);
  const expected = [...phases, ...phases].map(p => [p.amount, p.frequency, p.period, p.unit, p.days]);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(m => [m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.frequency,
      m.schedule?.recurrence?.period, m.schedule?.recurrence?.periodUnit,
      m.schedule?.recurrence?.courseLength?.value])).toEqual(expected);
  }
});
