import { describe, expect, it } from "vitest";
import { MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, parseSig } from "../src/index";

function graphs(value: unknown, out: { actionCount: number; relations: (string | undefined)[] }[] = []) {
  if (!value || typeof value !== "object") return out;
  const row = value as { url?: string; extension?: { url: string; extension?: { url: string; valueCode?: string }[] }[] };
  if (row.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL && row.extension) {
    const relations: (string | undefined)[] = [];
    let actionCount = 0;
    for (const field of row.extension) {
      if (field.url === "action") actionCount++;
      if (field.url === "connector") relations.push(field.extension?.find(e => e.url === "coordination")?.valueCode);
    }
    out.push({ actionCount, relations });
  } else {
    for (const child of Object.values(value)) graphs(child, out);
  }
  return out;
}

describe("Unmeasured native Action domain ownership", () => {
  const member = ["Rub the eye", "touch the applicator", "wash the face", "wipe the lips"];
  for (const [marker, relation] of [["and", "conjunction"], ["or", "disjunction"]]) {
    it(`retains 12 distinct positive Actions and each authored ${marker} link`, () => {
      const input = member.concat(member, member).join(` ${marker} `) + ".";
      const parsed = parseSig(input, { locale: "en" });
      expect(parsed.meta.canonical!.clauses).toHaveLength(1);
      const graph = parsed.meta.canonical!.clauses[0].instructionGraph!;
      expect(graph.actions).toHaveLength(12);
      expect(new Set(graph.actions.map(action => action.span.start)).size).toBe(12);
      const relations = Array(11).fill(relation);
      expect(graph.connectorSpans?.map(edge => edge.coordination)).toEqual(relations);
      for (const wire of [parsed.fhir, parsed.fhirNext]) {
        expect(graphs(wire)).toEqual([{ actionCount: 12, relations }]);

      }
      expect(parsed.fhir.every(row => !row.timing && !row.doseAndRate?.length)).toBe(true);
    });
  }
});
