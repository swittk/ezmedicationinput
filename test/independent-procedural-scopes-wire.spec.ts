import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it("keeps each registered condition attached to its own selected procedure", () => {
  const result = parseSig("If flagstone, clean skin If sapphire, wash hands", { symptomMap: {
    first: { text: "stone", aliases: ["flagstone"], coding: { system: "urn:test:scope", code: "stone" } },
    second: { text: "gem", aliases: ["sapphire"], coding: { system: "urn:test:scope", code: "gem" } }
  } });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["clean", "wash"]);
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.coding?.code]))
      .toEqual([["if", 0, "stone"], ["if", 1, "gem"]]);
    expect(graph?.connectorSpans ?? []).toHaveLength(0);
    expect(rows[0].amounts).toBeUndefined();
    expect(rows[0].asNeeded).toBeFalsy();
  }
});

it("does not turn independently guarded actions into one shared guard or OR", () => {
  const source = "If irritated, clean skin If dizzy, clean skin If redness develops, wash hands";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const graph = importCanonicalCourse(structuredClone(wire)).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.text]))
      .toEqual([["if", 0, "irritated"], ["if", 1, "dizzy"], ["if", 2, "redness develops"]]);
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["clean", "clean", "wash"]);
  }
});

it("retains a genuinely shared guard over an explicit ordered procedure", () => {
  const result = parseSig("If dizzy, clean skin then wash hands");
  expect(result.meta.leftoverText).toBeUndefined();
  const graph = result.meta.canonical.course!.stages[0].administrations[0].syntax?.instructionGraph;
  expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex])).toEqual([["if", 0], ["if", 1], ["then", 1]]);
});

it("keeps authored AND and OR on their own guarded Actions across all wire views", () => {
  const result = parseSig("If irritated, clean skin or if redness develops, wash hands and if dizzy, clean skin");
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    const graph = rows[0].syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["clean", "wash", "clean"]);
    expect(graph?.relations?.map(edge => [edge.kind, edge.toActionIndex, edge.condition?.text]))
      .toEqual([["if", 0, "irritated"], ["if", 1, "redness develops"], ["if", 2, "dizzy"]]);
    expect(graph?.connectorSpans?.map(span => [span.coordination, span.actionEndpoints?.leftActionIndex,
      span.actionEndpoints?.rightActionIndex])).toEqual([["disjunction", 0, 1], ["conjunction", 1, 2]]);
    expect(rows[0].amounts).toBeUndefined();
  }
});
