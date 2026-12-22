import { expect, it } from "vitest";
import { AdviceRelation, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z", query = { from, orderedAt: from, timeZone: "UTC", limit: 10 };

it.each([
  ["Hold before Monday and Wednesday", AdviceRelation.Before],
  ["Hold after Monday and Wednesday", AdviceRelation.After],
  ["Hold until Monday and Wednesday.", AdviceRelation.Until],
  ["Do not take before Monday and Wednesday", AdviceRelation.Before],
  ["Do not take after Monday and Wednesday.", AdviceRelation.After],
  ["งดก่อนวันจันทร์และวันพุธ", AdviceRelation.Before],
  ["งดหลังวันจันทร์และวันพุธ.", AdviceRelation.After]
] as const)("keeps the written relative Calendar on a non-executable warning: %s", (source, relation) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    toFhirR5Dosages(structuredClone(parsed.fhirNext))]) {
    const course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
    const action = member.syntax?.instructionGraph?.actions[0];
    expect(action?.sourceText).toBe(source.replace(/\.$/u, ""));
    expect(action?.args.length).toBeGreaterThan(0);
    expect(action?.args.every(a => a.relation === relation)).toBe(true);
    const [row] = projectCanonicalCourse(course).fhir;
    expect(row?.doseAndRate).toBeUndefined();
    expect(row?.timing?.repeat?.dayOfWeek).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual([]);
  }
});
