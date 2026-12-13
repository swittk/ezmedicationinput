import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

for (const [locale, separator, actions, additional] of [
  ["en", "; ", ["Take Averin", "Swallow Belora"], ["Take Averin"]],
  ["en", "; ", ["Use Averin", "Take Belora", "Use Celorin"], ["Use Averin", "Use Celorin"]],
  ["en", ", ", ["Take Averin", "Take Belora"], ["Take Averin"]],
  ["th", "; ", ["รับประทาน Averin", "กิน Belora", "รับประทาน Celorin"], ["รับประทาน Averin", "กิน Belora"]],
  ["en", "; ", ["Take Averin", "Take Belora", "Take Averin", "Take Celorin", "Take Delora"],
    ["Take Averin", "Take Belora", "Take Averin", "Take Celorin"]]
] as const) {
  const source = actions.join(separator);
  it(`keeps each authored occurrence and connector in ${source}`, () => {
    const result = parseSig(source, { locale });
    expect(result.meta.leftoverText).toBeFalsy();
    const course = result.meta.canonical.course;
    if (!course) throw new Error("Missing course");
    for (const value of [course, result.fhir, result.fhirNext]) {
      const rows = importCanonicalCourse(value).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      const graph = rows[0].syntax?.instructionGraph;
      if (!graph) throw new Error("Missing instruction graph");
      expect(rows[0].additionalInstructions?.map(item => item.text)).toEqual(additional);
      expect(graph.actions.map(a => a.sourceText)).toEqual(actions);
      expect(graph.relations).toHaveLength(actions.length - 1);
      let offset = 0;
      for (let i = 0; i < actions.length; i++) {
        const action = graph.actions[i];
        expect(action.span).toEqual({ start: offset, end: offset + actions[i].length });
        expect(action.args.map(arg => arg.text)).toEqual([actions[i].split(" ")[1]]);
        offset += actions[i].length;
        if (i + 1 < actions.length) {
          expect(graph.relations?.[i]).toMatchObject({ kind: "then", implicit: true, fromActionIndex: i,
            toActionIndex: i + 1, span: { start: offset, end: offset + separator.trim().length } });
          offset += separator.length;
        }
      }
      expect(rows[0].amounts?.length ?? 0).toBe(0);
      expect(rows[0].schedule).toBeUndefined();
    }
  });
}
