import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["Do not crush; chew, or break.", undefined],
  ["Do not crush. Chew, or break.", undefined],
  ["Do not crush, then chew, or break.", undefined],
  ["Do not crush, should chew, or break.", "should"],
  ["ห้ามบด แล้วเคี้ยว หรือ break", undefined]
] as const)("retains the original signed and separately licensed Actions near an opaque disjunct: %s", (source, modality) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const time = "2027-01-01T00:00:00Z";
  for (const order of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(order));
    const course = importCanonicalCourse(input);
    const rows = course.stages.flatMap(s => s.administrations);
    const actions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
    expect(course.instruction).toBe(source);
    expect(rows.every(row => !row.amounts?.length && !row.schedule && !row.choice)).toBe(true);
    expect(actions.map(action => [action.predicate.lemma, action.polarity, action.modality]))
      .toEqual([["crush", "negate", undefined], ["chew", undefined, modality]]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("break");
    expect(nextDueDosesDetailed(input, { orderedAt: time, from: time, timeZone: "UTC", limit: 8 })).toEqual([]);
  }
});
