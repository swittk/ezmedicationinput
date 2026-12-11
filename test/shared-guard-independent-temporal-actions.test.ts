import { describe, expect, it } from "vitest";
import { AdviceRelation, MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL, parseSig } from "../src/index";

function hasAuthoredConjunction(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const item = value as { url?: string; extension?: { url: string; extension?: { url: string; valueCode?: string }[] }[] };
  if (item.url === MEDICATION_INSTRUCTION_GRAPH_EXTENSION_URL && item.extension) {
    const actions = item.extension.filter(x => x.url === "action");
    if (actions.length === 2 && item.extension.some(x => x.url === "connector" &&
        x.extension?.some(f => f.url === "coordination" && f.valueCode === "conjunction"))) return true;
  }
  return Object.values(value).some(hasAuthoredConjunction);
}
describe("Independent temporal complements under a shared condition", () => {
  it("preserves two locally timed actions and the authored conjunction in both wires", () => {
    const input = "ถ้าระคายเคือง ล้างหน้า หลังเขย่าขวดก่อนใช้ และล้างมือ หลังเขย่าขวดก่อนใช้";
    const result = parseSig(input, { locale: "th" });
    const graph = result.meta.canonical!.clauses[0].instructionGraph!;
    expect(graph.actions.map(a => input.slice(a.span.start, a.span.end)))
      .toEqual(["ล้างหน้า หลังเขย่าขวดก่อนใช้", "ล้างมือ หลังเขย่าขวดก่อนใช้"]);
    for (const [i, a] of graph.actions.entries()) {
      expect(a.args.filter(x => x.relation === AdviceRelation.After).map(x => x.text))
        .toEqual(["เขย่าขวด"]);
      expect(graph.relations?.some(x => x.kind === AdviceRelation.If && x.toActionIndex === i)).toBe(true);
    }
    expect(hasAuthoredConjunction(result.fhir)).toBe(true);
    expect(hasAuthoredConjunction(result.fhirNext)).toBe(true);
    expect(result.fhir.every(row => !row.timing && !row.doseAndRate?.length)).toBe(true);
  });
});
