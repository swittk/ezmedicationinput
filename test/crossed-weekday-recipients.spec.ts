import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const stem = "Instill 1 drop in the right eye and left eye at 08:00 and 20:00";
const right = "; skip the right-eye evening dose on Fridays";
const left = "; skip the left-eye morning dose on Saturdays";
const orderedAt = "2026-12-04T00:00:00Z";

it.each([right + left, left + right])("keeps both warnings on their own date, eye and clock: %s", suffix => {
  const source = stem + suffix;
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const expected = [
    ["04T08:00", "right eye"], ["04T08:00", "left eye"], ["04T20:00", "left eye"],
    ["05T08:00", "right eye"], ["05T20:00", "right eye"], ["05T20:00", "left eye"],
    ["06T08:00", "right eye"], ["06T08:00", "left eye"], ["06T20:00", "right eye"], ["06T20:00", "left eye"]
  ];
  for (const data of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const wire = structuredClone(data), course = importCanonicalCourse(wire);
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(4);
    for (const row of members) expect(row.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
    const due = nextDueDosesDetailed(wire, { orderedAt, from: orderedAt, timeZone: "UTC", limit: expected.length });
    expect(due.map(dose => [dose.time.slice(8, 16), dose.administration.target?.text])).toEqual(expected);
  }
});
