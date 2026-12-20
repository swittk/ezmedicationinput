import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const provider = { symptomMap: { smoky: { text: "Smoke", coding: { system: "urn:provider:finding", code: "smoke" } } } };
const ordered = "If dizzy, monitor blood pressure then wash hands";
it.each([
  [ordered, ["observe", "wash"], "404640003"],
  ["If dizzy monitor blood pressure then monitor blood pressure", ["observe", "observe"], "404640003"],
  ["If smoky, monitor temperature then check pulse", ["observe", "check"], "smoke"],
  ["ถ้าเวียนศีรษะ ตรวจความดันโลหิต แล้ว ล้างมือ", ["check", "wash"], "404640003"],
  [ordered + " then wash hands.", ["observe", "wash", "wash"], "404640003"]
] as const)("keeps the original condition on each ordered instruction: %s", (source, verbs, code) => {
  const p = parseSig(source, provider);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const stages = importCanonicalCourse(structuredClone(wire)).stages;
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const row = stages[0].administrations[0], graph = row.syntax!.instructionGraph!;
    expect(row.amounts).toBeUndefined();
    expect(row.asNeeded).toBeFalsy();
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual(verbs);
    const guardTargets = [], links = [];
    for (const relation of graph.relations ?? []) {
      if (relation.kind === "if") {
        expect(relation.condition?.coding?.code).toBe(code);
        guardTargets.push(relation.toActionIndex);
      }
      if (relation.kind === "then") links.push([relation.fromActionIndex, relation.toActionIndex]);
    }
    expect(guardTargets).toEqual(verbs.map((_, i) => i));
    expect(links).toEqual(verbs.slice(1).map((_, i) => [i, i + 1]));
  }
});

it.each([true, false])("keeps a neighboring prescription outside a guarded group, prescription first = %s", first => {
  const med = "Take 2 tablets daily";
  const p = parseSig((first ? med + ". " + ordered : ordered + ". " + med) + ".");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const wire of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    const dose = rows[first ? 0 : 1], advice = rows[first ? 1 : 0];
    expect(dose.amounts?.[0].quantity?.value).toBe(2);
    expect(dose.schedule?.recurrence?.frequency).toBe(1);
    expect(dose.predicate).toBeUndefined();
    expect(dose.asNeeded).toBeFalsy();
    expect(advice.amounts).toBeUndefined();
    expect(advice.syntax?.instructionGraph).toMatchObject({ actions: [{ predicate: { lemma: "observe" } },
      { predicate: { lemma: "wash" } }], relations: [
      { kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }, { kind: "then", fromActionIndex: 0, toActionIndex: 1 }] });
  }
});
