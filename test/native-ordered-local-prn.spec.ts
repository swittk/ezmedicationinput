import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["if needed", "if needed", [true, true]],
  ["if needed for pain", "", [true, false]],
  ["", "if needed for fever", [false, true]]
] as const)("keeps a local PRN on its own ordered clock and dose", (morning, evening, needed) => {
  const first = ["Take 1 tablet at 08:00", morning].filter(Boolean).join(" ");
  const second = ["take 2 tablets at 21:00", evening].filter(Boolean).join(" ");
  const parsed = parseSig(first + "; then " + second);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    expect(members.map(member => member.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["21:00:00"]]);
    expect(members.map(member => !!member.asNeeded)).toEqual(needed);
  }
});
