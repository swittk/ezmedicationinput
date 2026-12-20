import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["If smoky then call the clinic", ["call"], "if"],
  ["Unless dizzy then call the clinic", ["call"], "unless"],
  ["If rash then no driving", ["drive"], "if"],
  ["If smoky then check pulse then wash hands", ["check", "wash"], "if"]
] as const)("a completed conditional does not absorb or hide the following dose: %s", (advice, actions, condition) => {
  const p = parseSig(advice + ". Take 2 tablets daily.", {
    symptomMap: { smoky: { text: "Smoke", coding: { system: "urn:test:condition", code: "smoke" } } }
  });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const [instruction, dose] = rows;
    expect(dose.amounts?.[0].quantity?.value).toBe(2);
    expect(dose.schedule?.recurrence?.frequency).toBe(1);
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.predicate).toBeUndefined();
    expect(instruction.amounts).toBeUndefined();
    const graph = instruction.syntax?.instructionGraph;
    expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(actions);
    const conditions = [], links = [];
    for (const edge of graph?.relations ?? []) {
      if (edge.kind === condition) conditions.push(edge.toActionIndex);
      if (edge.kind === "then") links.push([edge.fromActionIndex, edge.toActionIndex]);
    }
    expect(conditions).toEqual(actions.map((_, i) => i));
    expect(links).toEqual(actions.length === 2 ? [[0, 1]] : []);
  }
});
