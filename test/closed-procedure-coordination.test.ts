import { describe, expect, it } from "vitest";
import { parseSig } from "../src/index";

describe("Closed procedure coordination preserves authored action ownership", () => {
  for (const [word, relation] of [["and", "conjunction"], ["or", "disjunction"]]) {
    it("retains repeated procedures, their objects, and their " + word + " links", () => {
      const group = ["rub the eye", "touch the applicator", "rinse with water", "wash the face"];
      const text = "Do not " + group.concat(group).join(" " + word + " ") + ".";
      const parsed = parseSig(text, { locale: "en" });
      expect(parsed.meta.canonical?.clauses).toHaveLength(1);
      const graph = parsed.meta.canonical!.clauses[0].instructionGraph!;
      expect(graph.actions.map(a => a.polarity)).toEqual(Array(8).fill("negate"));
      expect(graph.connectorSpans?.map(e => e.coordination)).toEqual(Array(7).fill(relation));
      expect(graph.actions.map(a => text.slice(a.span.start, a.span.end).toLowerCase().replace(/^do not /, "")))
        .toEqual(group.concat(group));
      expect(parsed.fhir.every(row => !row.timing && !row.doseAndRate?.length)).toBe(true);
    });
  }
});
