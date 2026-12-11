import { describe, expect, it } from "vitest";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, parseSig } from "../src/index";

interface Extension { url?: string; extension?: Extension[]; valueInteger?: number; valueCode?: string }
function findGraph(value: unknown): Extension | undefined {
  if (!value || typeof value !== "object") return;
  const item = value as Extension;
  if (item.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL) return item;
  for (const child of Object.values(value)) {
    const graph = findGraph(child);
    if (graph) return graph;
  }
}

describe("Shared condition over a native coordinated Action domain", () => {
  const members = ["wash hands", "clean the skin", "wipe the lips", "wash the face"];
  for (const [marker, coordination] of [["and", "conjunction"], ["or", "disjunction"]]) {
    it(`keeps all 12 ${marker} alternatives under their single written predicate`, () => {
      const input = "If irritated, " + members.concat(members, members).join(` ${marker} `) + ".";
      const result = parseSig(input, { locale: "en" });
      expect(result.meta.canonical!.clauses).toHaveLength(1);
      const graph = result.meta.canonical!.clauses[0].instructionGraph!;
      expect(graph.actions).toHaveLength(12);
      expect(new Set(graph.actions.map(action => action.span.start)).size).toBe(12);
      expect(graph.coverage?.complete).toBe(true);
      expect(graph.connectorSpans?.map(link => link.coordination)).toEqual(Array(11).fill(coordination));
      const targets = Array.from({ length: 12 }, (_, index) => index);
      const relations = graph.relations?.filter(relation => relation.kind === "if");
      expect(relations?.map(relation => relation.toActionIndex)).toEqual(targets);
      expect(relations?.every(relation => relation.span?.start === 0 && relation.span.end === 13)).toBe(true);
      for (const wire of [result.fhir, result.fhirNext]) {
        const fields = findGraph(wire)?.extension;
        expect(fields?.filter(row => row.url === "action")).toHaveLength(12);
        expect(fields?.filter(row => row.url === "connector")).toHaveLength(11);
        expect(fields?.filter(row => row.url === "graphRelation")
          .map(row => row.extension?.find(field => field.url === "toActionIndex")?.valueInteger)).toEqual(targets);
      }
      expect(result.fhir.every(row => !row.timing && !row.doseAndRate?.length)).toBe(true);
    });
  }
});
