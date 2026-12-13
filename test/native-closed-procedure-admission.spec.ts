import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src/index";

describe("native closed procedure admission", () => {
  it.each([
    [" before ", ".", ["clean", "clean", "clean"], "rinse with clean water before shake bottle"],
    [" and ", "", ["clean", "shake", "clean", "shake", "clean", "shake"], "rinse with clean water"]
  ] as const)("keeps the authored preparation across %s and its terminal boundary", (link, terminal, lemmas, activity) => {
    const preparation = "clean external intimate area before rinse with clean water" + link + "shake bottle";
    const source = "C" + [preparation, preparation, preparation].join(" and ").slice(1) +
      " then take 1 tablet daily" + terminal;
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      expect(course.stages).toHaveLength(1);
      const stage = course.stages[0];
      expect(stage.administrations).toHaveLength(1);
      const graph = stage.administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(lemmas);
      let ordinal = 0;
      for (const action of graph.actions) {
        if (action.predicate.lemma === "clean") {
          const start = source.indexOf(activity, ordinal);
          expect(action.args).toMatchObject([
            { role: "site", text: "external intimate area" },
            { role: "activity", relation: "before", text: activity, span: { start, end: start + activity.length } }
          ]);
          ordinal = start + activity.length;
        } else {
          expect(action.args).toMatchObject([{ role: "container", text: "bottle" }]);
        }
      }
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: "then", text: "then", administrationTarget: true, toActionIndex: lemmas.length - 1
      }));
      const [row] = projectCanonicalCourse(course).fhir;
      expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(row.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    }
  });
});
