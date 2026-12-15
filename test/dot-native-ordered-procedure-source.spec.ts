import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseInstructionActions, parseSig } from "../src";

it.each([
  { text: "Shake bottle then rinse", actions: ["shake", "rinse"], containers: 1 },
  { text: "Shake bottle then shake bottle then rinse", actions: ["shake", "shake", "rinse"], containers: 2 },
  { text: "Rinse mouth then rinse mouth", actions: ["rinse_mouth", "rinse_mouth"], containers: 0 }
])("retains every authored procedure and complement without inferring a dose: $text", ({ text, actions, containers }) => {
  const frames = parseInstructionActions(text);
  expect(frames.map(frame => frame.predicate.lemma)).toEqual(actions);
  const vessels = frames.flatMap(frame => frame.args.filter(argument => argument.role === "container"));
  expect(vessels).toHaveLength(containers);
  for (const vessel of vessels) expect(vessel.text.toLowerCase()).toBe("bottle");
  for (let i = 1; i < frames.length; i++) expect(frames[i].span.start).toBeGreaterThan(frames[i - 1].span.end);
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const output of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(output)));
    expect(course.instruction).toBe(text);
    for (const stage of course.stages)
      for (const administration of stage.administrations)
        expect(administration.amounts ?? []).toHaveLength(0);
  }
});

it("preserves every occurrence and ordered dependency in a long chain, including registered Material vocabulary", () => {
  const text = "Shake bottle then ".repeat(15) + "rinse.";
  const base = parseSig(text);
  const instructionConceptMap = Object.fromEntries(Array.from({ length: 128 }, (_, i) =>
    ["unrelated-liquid-" + i, { role: AdviceArgumentRole.Material, display: "Test solution " + i }]));
  const extended = parseSig(text, { instructionConceptMap });
  expect(extended.fhir).toEqual(base.fhir);
  expect(extended.fhirNext).toEqual(base.fhirNext);
  for (const wire of [extended.meta.canonical.course!, extended.fhir, extended.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const graphs = course.stages.flatMap(stage => stage.administrations)
      .flatMap(member => member.syntax?.instructionGraph ? [member.syntax.instructionGraph] : []);
    const actions = graphs.flatMap(graph => graph.actions);
    expect(actions.map(action => action.predicate.lemma)).toEqual([...Array(15).fill("shake"), "rinse"]);
    expect(new Set(actions.map(action => action.span.start)).size).toBe(16);
    for (let i = 0; i < 15; i++)
      expect(actions[i].args).toMatchObject([{ role: AdviceArgumentRole.Container, text: "bottle" }]);
  }
  expect(extended.meta.leftoverText).toBeUndefined();
});
