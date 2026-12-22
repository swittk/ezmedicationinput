import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const start = "2027-01-04T00:00:00Z";
const query = { from: start, orderedAt: start, timeZone: "UTC", limit: 8 };

it.each([
  ["en", "Do not crush, then swallow the tablet whole", "the tablet", "whole"],
  ["th", "ห้ามบด แล้วกลืนยาเม็ดทั้งเม็ด", "ยาเม็ด", "ทั้งเม็ด"]
] as const)("keeps the original prohibition separate from a whole-tablet command (%s)", (locale, source, object, manner) => {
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
    expect(graph.actions).toHaveLength(2);
    expect(graph.actions[0]).toMatchObject({ predicate: { lemma: "crush" }, polarity: "negate", args: [] });
    expect(graph.actions[1]).toMatchObject({ predicate: { lemma: "swallow" },
      args: [{ role: "object", text: object }, { role: "manner", text: manner }] });
    expect(graph.actions[1].polarity).toBeUndefined();
    expect(graph.relations).toEqual([expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1 })]);
    expect(nextDueDoses(order, query)).toEqual([]);
  }
});
