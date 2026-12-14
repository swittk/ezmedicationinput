import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, type AdviceFrame, type CanonicalInstructionGraph } from "../src";

it.each([
  ["en", "Shake the bottle before use then wash the hands then wipe the skin", " then ", "use", "the hands", "the skin"],
  ["th", "เขย่าขวดก่อนใช้ แล้วล้างมือ แล้วเช็ดผิว", " แล้ว", "ใช้", "มือ", "ผิว"]
] as const)("keeps a separate selected Before Event in every procedure member (%s)",
  (locale, step, then, activity, hand, skin) => {
    const result = parseSig([step, step, step, step].join(then) + ".", { locale });
    expect(result.meta.leftoverText).toBeFalsy();
    for (const source of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(source)));
      const graphs: CanonicalInstructionGraph[] = [];
      for (const stage of course.stages) for (const administration of stage.administrations) {
        const graph = administration.syntax?.instructionGraph;
        if (graph) graphs.push(graph);
      }
      expect(graphs).toHaveLength(4);
      for (const graph of graphs) {
        const actions = graph.actions;
        expect(actions.map(a => a.predicate.lemma)).toEqual(["shake", "wash", "wipe"]);
        expect(actions[0].args.filter(a => a.role === "activity")).toEqual([
          expect.objectContaining({ relation: "before", text: activity })
        ]);
        expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "site", text: hand }));
        expect(actions[2].args).toContainEqual(expect.objectContaining({ role: "site", text: skin }));
        expect(actions[1].args.some(a => a.role === "activity")).toBe(false);
        expect(actions[2].args.some(a => a.role === "activity")).toBe(false);
      }
    }
  });

it("keeps the authored configured Site through each independently selected member", () => {
  const step = "Shake the bottle before use then wash the hands then wipe the skin";
  const result = parseSig([step, step, step, step].join(" then ") + ".", {
    locale: "en",
    instructionConceptMap: {
      hands: { role: AdviceArgumentRole.Site, code: "custom-hand-site", display: "Configured hand site" }
    }
  });
  for (const source of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(source)));
    const actions: AdviceFrame[] = [];
    for (const stage of course.stages) for (const administration of stage.administrations)
      for (const action of administration.syntax?.instructionGraph?.actions ?? []) actions.push(action);
    const washes = actions.filter(a => a.predicate.lemma === "wash");
    expect(washes).toHaveLength(4);
    for (const wash of washes) {
      expect(wash.args).toContainEqual(expect.objectContaining({
        role: "site", text: "the hands", coding: expect.objectContaining({ code: "custom-hand-site" })
      }));
    }
  }
});
