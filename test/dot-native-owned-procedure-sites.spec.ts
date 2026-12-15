import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each(["; ", " then "])("keeps every actual procedure and its own Site across %j", join => {
  const input = ["Wash the hands", "clean the skin", "shake the bottle", "wash hands"].join(join) + ".";
  const result = parseSig(input, { locale: "en" });
  expect(result.meta.leftoverText).toBeUndefined();
  const graph = result.meta.canonical.clauses[0].instructionGraph!;
  expect(graph.actions.map(action => [action.predicate.lemma, action.args[0].text])).toEqual([
    ["wash", "the hands"], ["clean", "the skin"], ["shake", "the bottle"], ["wash", "hands"]
  ]);
  expect(graph.relations?.map(link => [link.kind, link.fromActionIndex, link.toActionIndex])).toEqual([
    ["then", 0, 1], ["then", 1, 2], ["then", 2, 3]
  ]);
  for (const exported of [result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(exported);
    const members = course.stages.flatMap(stage => stage.administrations);
    const actions = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => action.predicate.lemma)).toEqual(["wash", "clean", "shake", "wash"]);
    expect(actions[0].args[0].coding?.code).toBe("85562004");
    expect(actions[1].args[0].coding?.code).toBe("181469002");
    expect(members.some(member => member.amounts?.length)).toBe(false);
  }
});

it("retains authored Thai procedure Sites and their sequence", () => {
  const result = parseSig("เขย่าขวด; ล้างมือ; เช็ดผิว.", { locale: "th" });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const value of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(value);
    const graphs = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
      member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []));
    expect(graphs.flatMap(g => g.actions.map(a => a.predicate.lemma))).toEqual(["shake", "wash", "wipe"]);
    expect(graphs.flatMap(g => g.actions.slice(1).map(a => a.args[0].text))).toEqual(["มือ", "ผิว"]);
  }
});
