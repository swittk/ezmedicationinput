import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

describe("the selected procedural condition ends before the consequent", () => {
  it.each([
    ["if irritation occurs", " ", "stop use"],
    ["if irritation occurs", "    ", "stop use"],
    ["if irritation occurs,", " ", "stop use"],
    ["if irritation occurs then", " ", "stop use"],
    ["if nausea develops", " ", "stop use"],
    ["ถ้าเวียนศีรษะ", " ", "หยุดยา"]
  ])("keeps only the authored marker and predicate in %s%s%s", (condition, gap, action) => {
    const source = condition + gap + action;
    const p = parseSig(source);
    expect(p.input).toBe(source);
    expect(p.meta.leftoverText).toBeFalsy();
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = structuredClone(view), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      const graph = member.syntax?.instructionGraph!;
      expect(graph.actions).toHaveLength(1);
      const [edge] = graph.relations!;
      expect(edge).toMatchObject({ kind: "if", text: condition, toActionIndex: 0,
        span: { start: 0, end: condition.length } });
      expect(source.slice(edge.span!.start, edge.span!.end)).toBe(condition);
      expect(graph.actions[0].span).toEqual({ start: condition.length + gap.length, end: source.length });
      expect(graph.coverage).toMatchObject({
        understoodCharacters: condition.length + action.length, opaqueCharacters: 0, complete: true, ratio: 1
      });
      expect(input).toEqual(view);
    }
  });
});
