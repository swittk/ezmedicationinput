import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

type Parse = ReturnType<typeof parseSig>;

function* graphs(parsed: Parse) {
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const value of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts?.length ?? 0).toBe(0);
    expect(member.schedule?.recurrence).toBeUndefined();
    const graph = member.syntax?.instructionGraph;
    expect(graph).toBeDefined();
    yield graph!;
  }
}

it("retains both authored instructions without inventing a dose", () => {
  for (const graph of graphs(parseSig("Stop use and call your doctor"))) {
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["stop", "call"]);
    expect(graph.relations?.some(relation => relation.kind === "if") ?? false).toBe(false);
  }
});

it.each([
  ["If you develop a rash, stop use and call your doctor", "call", "you develop a rash"],
  ["If you experience blurred vision, stop use and consult a doctor", "consult", "you experience blurred vision"]
])("keeps the authored safety predicate on both coordinated consequents (%s)", (source, followUp, finding) => {
  for (const graph of graphs(parseSig(source))) {
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["stop", followUp]);
    expect(graph.relations?.filter(relation => relation.kind === "if")).toEqual([
      expect.objectContaining({ toActionIndex: 0, condition: expect.objectContaining({ text: finding }) }),
      expect.objectContaining({ toActionIndex: 1, condition: expect.objectContaining({ text: finding }) })
    ]);
  }
});

it("keeps a configured symptom on both selected actions without a new lexical shortcut", () => {
  const parsed = parseSig("If you develop violet welts, stop use and call your doctor", {
    symptomMap: { welts: { text: "violet welts", coding: { system: "urn:clinic", code: "welts" } } }
  });
  for (const graph of graphs(parsed)) {
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["stop", "call"]);
    expect(graph.relations?.filter(relation => relation.kind === "if")).toEqual([
      expect.objectContaining({ toActionIndex: 0, condition: expect.objectContaining({ coding: { system: "urn:clinic", code: "welts" } }) }),
      expect.objectContaining({ toActionIndex: 1, condition: expect.objectContaining({ coding: { system: "urn:clinic", code: "welts" } }) })
    ]);
  }
});

it("uses the custom action's declared safety port without replacing its vocabulary", () => {
  const options = { instructionActionMap: { "sit down": { code: "clinic-seat", display: "Sit down",
    semanticClass: "procedure" as const, procedural: false, safetyScopeTarget: true as const } } };
  for (const graph of graphs(parseSig("If dizzy, sit down and call your doctor", options))) {
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(["clinic-seat", "call"]);
    expect(graph.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "conjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(graph.relations?.filter(relation => relation.kind === "if").map(relation => relation.toActionIndex)).toEqual([0, 1]);
  }
});
