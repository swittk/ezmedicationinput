import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const provider: ParseOptions = { instructionActionMap: { wardpage: {
  code: "wardpage", display: "Page the ward", semanticClass: "communicate", procedural: true,
  argumentParser: "object-duration", argumentParserConfig: { directObjectCategory: "recipient" },
  realizer: "object-duration"
} } };

it.each([
  ["Call clinic if dizzy", "call", "dizzy", "404640003"],
  ["Notify your doctor if fever persists", "notify", "fever persists", "386661006"],
  ["Wardpage the clinic if dizzy", "wardpage", "dizzy", "404640003"],
  ["Avoid contact with eyes if dizzy", "avoid", "dizzy", "404640003"],
  ["โทรหาคลินิกถ้าเวียนศีรษะ", "call", "เวียนศีรษะ", "404640003"],
  ["Call the clinic if quorvexa", "call", "quorvexa", undefined],
] as const)("keeps the authored condition on its own directive: %s", (source, lemma, condition, code) => {
  const p = parseSig(source, provider);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts ?? []).toHaveLength(0);
    expect(rows[0].asNeeded).toBeFalsy();
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions).toHaveLength(1);
    expect(graph?.actions[0].predicate.lemma).toBe(lemma);
    const edge = graph?.relations?.find(relation => relation.kind === "if");
    expect(edge?.toActionIndex).toBe(0);
    const leaf = edge?.condition && !("operator" in edge.condition) ? edge.condition : undefined;
    expect(leaf?.text).toBe(condition);
    expect(leaf?.coding?.code).toBe(code);
  }
});

it("does not apply the follow-up condition to either neighboring dose", () => {
  const p = parseSig("Take 1 tablet at 08:00. Notify your doctor if dizzy. Take 2 tablets at 21:00.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.amounts?.[0]?.quantity.value, row.schedule?.recurrence?.clocks, !!row.asNeeded]))
      .toEqual([[1, ["08:00:00"], false], [2, ["21:00:00"], false]]);
    expect(rows[0].syntax?.instructionGraph?.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }]);
    expect(rows[1].syntax?.instructionGraph?.relations ?? []).toHaveLength(0);
  }
});
