import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src/index";

describe("independently guarded native Activity targets", () => {
  const prefix = "If irritated, clean skin after rinse with warm water and if redness develops, wash hands after rinse with clean water";
  it.each([["and", ""], ["and", "."], ["or", "."]] as const)(
    "retains each guard, Activity, and %s link with terminal %j", (marker, terminal) => {
    const arm = marker === "or" ? prefix.replace(" and if ", " or if ") : prefix;
    const source = arm + " and " + arm + terminal;
    const parsed = parseSig(source);
    const predicates = ["irritated", "redness develops", "irritated", "redness develops"];
    const materials = ["warm water", "clean water", "warm water", "clean water"];
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(value)));
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["clean", "wash", "clean", "wash"]);
      const predicatesRead = graph.relations!.filter(e => e.kind === "if");
      expect(predicatesRead).toHaveLength(4);
      for (let i = 0; i < graph.actions.length; i++) {
        const action = graph.actions[i], guard = predicatesRead[i];
        const activity = action.args.find(a => a.role === "activity")!;
        expect(activity).toMatchObject({ text: "rinse with " + materials[i], relation: "after" });
        expect(source.slice(activity.span!.start, activity.span!.end)).toBe(activity.text);
        expect(activity.span!.end).toBe(action.span!.end);
        expect(guard).toMatchObject({ kind: "if", toActionIndex: i, condition: { text: predicates[i] } });
        expect(source.slice(guard.span!.start, guard.span!.end).toLowerCase()).toBe("if " + predicates[i] + ",");
        if (i) expect(guard.span!.start).toBeGreaterThan(graph.actions[i - 1].span!.end);
      }
      expect(graph.connectorSpans?.map(s => [s.text, s.coordination,
        s.actionEndpoints?.leftActionIndex, s.actionEndpoints?.rightActionIndex])).toEqual([
        [marker, marker === "or" ? "disjunction" : "conjunction", 0, 1],
        ["and", "conjunction", 1, 2],
        [marker, marker === "or" ? "disjunction" : "conjunction", 2, 3]
      ]);
    }
  });
});
