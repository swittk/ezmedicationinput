import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 8 };

it.each([
  ["en", "Do not crush chew or swallow the tablets.", ["crush", "chew", "swallow"], "the tablets"],
  ["th", "ห้ามเคี้ยว บด หรือกลืนแคปซูล.", ["chew", "crush", "swallow"], "แคปซูล"]
] as const)("keeps all actions under the original undosed prohibition (%s)", (locale, source, actions, object) => {
  const parsed = parseSig(source, { locale });
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const order of [parsed.meta.canonical.course!, wire(parsed.fhir), wire(parsed.fhirNext),
    wire(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
    const rows = importCanonicalCourse(order).stages[0].administrations;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.amounts).toBeUndefined();
    expect(row.schedule).toBeUndefined();
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.map(frame => [frame.predicate.lemma, frame.polarity]))
      .toEqual(actions.map(lemma => [lemma, "negate"]));
    expect(graph.actions[2].args).toMatchObject([{ role: "object", text: object }]);
    expect(nextDueDoses(order, query)).toEqual([]);
  }
});
