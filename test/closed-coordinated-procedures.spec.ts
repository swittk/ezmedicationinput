import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const first = "Wash hands with soap and dry hands with a clean cloth";
const second = "Wash hands with soap and dry hands with a sterile cloth";

it.each([2, 4, 8])("preserves each coordinated procedure and its own nominal and route (%i)", count => {
  const programs = Array.from({length: count}, (_, i) => i % 2 === 0 ? first : second);
  const result = parseSig(programs.join("; ") + ".", {locale: "en"});
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(count);
    for (let i = 0; i < count; i++) {
      const {syntax, route} = rows[i], graph = syntax?.instructionGraph;
      expect(route?.coding?.[0]?.code).toBe("6064005");
      expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["wash", "dry"]);
      expect(graph?.actions[0].args.map(a => a.text)).toEqual(["hands", "soap"]);
      expect(graph?.actions[1].args.map(a => a.text)).toEqual(["hands", i % 2 === 0 ? "a clean cloth" : "a sterile cloth"]);
    }
  }
});

it("keeps an actual directive outside the determined accompaniment", () => {
  const result = parseSig("Wash hands with soap and dry hands with a clean cloth; then clean the cloth.", {locale: "en"});
  const actions = result.meta.canonical.course?.stages.flatMap(stage =>
    stage.administrations.flatMap(row => row.syntax?.instructionGraph?.actions ?? []));
  expect(actions?.map(action => action.predicate.lemma)).toEqual(["wash", "dry", "clean"]);
  expect(actions?.[1].args.map(a => a.text)).toEqual(["hands", "a clean cloth"]);
});

it("honors a registered attributive action without needing the stock adjective", () => {
  const entry = "Wash hands with soap and dry hands with a polished cloth";
  const result = parseSig(entry + "; " + entry + ".", {locale: "en", instructionActionMap: {
    polished: {code: "clinic-polished", semanticClass: "procedure", display: "Polished",
      procedural: true, materialModifier: true}
  }});
  const rows = result.meta.canonical.course?.stages.flatMap(stage => stage.administrations);
  expect(rows).toHaveLength(2);
  for (const row of rows ?? []) {
    expect(row.syntax?.instructionGraph?.actions.map(a => a.predicate.lemma)).toEqual(["wash", "dry"]);
    expect(row.syntax?.instructionGraph?.actions[1].args.map(a => a.text)).toEqual(["hands", "a polished cloth"]);
  }
});
