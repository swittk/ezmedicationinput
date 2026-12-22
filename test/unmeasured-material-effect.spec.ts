import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

it.each([
  { source: "ละลายในน้ำแล้วดื่ม, อาจทำให้อาเจียน", explicit: false },
  { source: "ละลายในน้ำแล้วดื่ม แล้วอาจทำให้อาเจียน", explicit: true },
] as const)("preserves an unmeasured material, its actual consumption, and separate modal Effect: $source", row => {
  const parsed = parseSig(row.source, { locale: "th" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const fresh = JSON.parse(JSON.stringify(form)), course = importCanonicalCourse(fresh);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const [member] = members;
    expect(member.amounts ?? []).toEqual([]);
    expect(nextDueDoses(fresh, query)).toEqual([]);
    const graph = member.syntax?.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["dissolve", "cause"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "substance", conceptId: "water" }));
    expect(graph.actions[1]).toMatchObject({ modality: "may",
      args: [expect.objectContaining({ role: "object", conceptId: "422400008" })] });
    expect(graph.relations).toHaveLength(row.explicit ? 2 : 1);
    expect(graph.relations?.[0]).toMatchObject({ kind: "then", toActionIndex: 0, administrationTarget: true });
    if (row.explicit) {
      expect(graph.relations?.[1]).toMatchObject({ kind: "then", toActionIndex: 1, administrationSource: true });
    }
    expect(graph.relations).not.toContainEqual(expect.objectContaining({ fromActionIndex: 0, toActionIndex: 1 }));
  }
});
