import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(input: string) {
  const parsed = parseSig(input);
  const courses = [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(value => importCanonicalCourse(JSON.parse(JSON.stringify(value))));
  for (const course of courses) expect(course.instruction).toBe(input);
  return { leftover: parsed.meta.leftoverText, readings: courses.map(c => c.stages.flatMap(s => s.administrations)) };
}

it.each([
  ["1 tab bid, ", "shake well", ", and 2 tab at bedtime", 1, "tab", 2, "well"],
  ["1 tab bid, ", "shake well", ", 2 tab at bedtime", 1, "tab", 2, "well"],
  ["1 tab bid, ", "shake well", ", or 2 tab at night", 1, "tab", 2, "well"],
  ["5 ml tid, ", "shake well", ", or 2 ml at bedtime", 5, "mL", 3, "well"],
  ["5 มล. วันละ 3 ครั้ง, ", "เขย่าให้ทั่ว", ", และ 2 มล. เวลา 20:00", 5, "mL", 3, "ให้ทั่ว"],
] as const)("closes %s%s before the listed Amount in %s", (prefix, instruction, tail, value, unit, frequency, manner) => {
  const { leftover, readings } = views(prefix + instruction + tail);
  expect(leftover).toBe(tail);
  for (const rows of readings) {
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value, unit } }]);
    const recurrence = rows[0].schedule?.recurrence;
    expect(recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    expect(recurrence?.clocks).toBeUndefined();
    expect(recurrence?.anchors).toBeUndefined();
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{
      predicate: { lemma: "shake" }, span: { start: prefix.length, end: prefix.length + instruction.length },
      args: [{ role: "manner", text: manner }]
    }]);
  }
});

it.each([", and ", ", or ", ", "])("preserves the signed instruction preceding a second procedure and %j", join => {
  const { leftover, readings } = views("1 tab bid, do not chew and shake well" + join + "2 tab at bedtime");
  expect(leftover).toContain("2 tab at bedtime");
  for (const rows of readings) {
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
    expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
    expect(rows[0].syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "chew" }, polarity: "negate", span: { start: 11, end: 22 }
    });
  }
});

it("keeps a separately sequenced bedtime dose on its own member", () => {
  const { leftover, readings } = views("1 tab bid, shake well, then 2 tab at bedtime");
  expect(leftover).toBeFalsy();
  for (const rows of readings) {
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "shake" } }]);
    expect(rows[0].schedule?.recurrence?.anchors).toBeUndefined();
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
  }
});
