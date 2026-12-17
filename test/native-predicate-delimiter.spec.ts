import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 1, eventClock: { NOON: "12:00" } };

it.each([
  ["If dizzy, take 2 tablets at noon", 2, "dizziness"],
  ["If dizziness, take 2 tablets at noon", 2, "dizziness"],
  ["If you feel dizzy, take 2 tablets at noon", 2, "you feel dizzy"],
  ["If fever, inject 5 units at noon", 5, "fever"],
  ["If itching, apply 1 mL at noon", 1, "itching"],
  ["ถ้าเวียนศีรษะ, กิน 1 เม็ดตอนเที่ยง", 1, "เวียนศีรษะ"],
  ["Take 1 tablet at noon, if dizzy", 1, "dizziness"]
] as const)("preserves the indication on the selected measured schedule: %s", (source, amount, reason) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  expect(p.fhir).toHaveLength(1);
  expect(p.fhir[0].asNeededFor?.map(value => value.text)).toEqual([reason]);
  for (const wire of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const view = JSON.parse(JSON.stringify(wire)) as typeof wire;
    const course = importCanonicalCourse(view);
    expect(course.stages.flatMap(stage => stage.administrations.map(row => [
      row.amounts?.[0].quantity?.value, row.asNeeded, row.schedule?.recurrence?.anchors
    ]))).toEqual([[amount, true, ["NOON"]]]);
    expect(nextDueDosesDetailed(view, query).map(due => [
      due.time, due.asNeeded, due.administration.amounts?.[0].quantity?.value
    ])).toEqual([["2027-01-01T12:00:00+00:00", true, amount]]);
  }
});
