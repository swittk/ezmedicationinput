import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig } from "../src/index";

it.each([
  ["Take 1 tablet at 07:00, then if dizzy, take 2 tablets at noon.", "dizziness"],
  ["Inject 1 mL at 08:00, then if nauseated, inject 2 mL at noon.", "nauseated"],
  ["Take 1 tablet at 07:00; if nauseated, take 2 tablets at noon.", "nauseated"],
  ["กิน 1 เม็ด เวลา 07:00 แล้วถ้าเวียนศีรษะ ให้กิน 2 เม็ดเวลาเที่ยง", "dizziness"],
] as const)("keeps the authored predicate on its selected measured successor: %s", (input, symptom) => {
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const source of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const wire = JSON.parse(JSON.stringify(source));
    const course = importCanonicalCourse(wire);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(members[0].asNeeded).toBeFalsy();
    expect(members[1].asNeeded).toBe(true);
    expect(members[1].text?.toLowerCase()).toContain(symptom);
    expect(members[1].schedule?.recurrence?.anchors).toEqual(["NOON"]);
    const opportunities = nextDueDosesDetailed(wire, {
      from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
    });
    expect(opportunities.map(opportunity => opportunity.asNeeded)).toEqual([false, true]);
  }
});
