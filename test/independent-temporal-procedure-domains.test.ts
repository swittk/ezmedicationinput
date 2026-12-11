import { describe, expect, it } from "vitest";
import { AdviceRelation, parseSig } from "../src/index";
describe("Independent procedures retain their own temporal complements", () => {
  for (const separator of [". ", " and "]) {
    it("keeps the local temporal arguments and final warning with " + JSON.stringify(separator), () => {
      const text = "Clean the skin before rinse with water" + separator +
        "clean the wound after rinse with clean water before shake bottle then avoid contact with eyes";
      const result = parseSig(text, { locale: "en" });
      const graph = result.meta.canonical!.clauses[0].instructionGraph!;
      expect(graph.actions.map(a => a.predicate.semanticClass)).toEqual(["cleanse", "cleanse", "avoidance"]);
      expect(graph.actions[0].args.filter(a => a.relation === AdviceRelation.Before).map(a => a.text))
        .toEqual(["rinse with water"]);
      expect(graph.actions[1].args.filter(a => a.relation === AdviceRelation.After).map(a => a.text))
        .toEqual(["rinse with clean water before shake bottle"]);
      expect(graph.relations?.some(r => r.kind === AdviceRelation.Then && r.toActionIndex === 2)).toBe(true);
      expect(result.fhir.every(row => !row.timing && !row.doseAndRate?.length)).toBe(true);
    });
  }
});