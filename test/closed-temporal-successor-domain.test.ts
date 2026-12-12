import { describe, expect, it } from "vitest";
import { AdviceRelation, parseSig } from "../src/index";

const opening = "Clean the skin before rinse with water. Clean the wound after rinse with clean water before shake bottle";

describe("A complete successor does not reopen earlier temporal arguments", () => {
  for (const [tail, expectedClass] of [["avoid contact with eyes", "avoidance"], ["call the clinic", "communicate"]] as const) {
    it("preserves both authored temporal arguments before " + tail, () => {
      const result = parseSig(opening + " then " + tail, { locale: "en" });
      const graph = result.meta.canonical!.clauses[0].instructionGraph!;
      expect(graph.actions.map(a => a.predicate.semanticClass)).toEqual(["cleanse", "cleanse", expectedClass]);
      expect(graph.actions[0].args.find(a => a.relation === AdviceRelation.Before)?.text).toBe("rinse with water");
      expect(graph.actions[1].args.find(a => a.relation === AdviceRelation.After)?.text).toBe("rinse with clean water before shake bottle");
      expect(graph.relations?.some(r => r.kind === AdviceRelation.Then && r.fromActionIndex === 1 && r.toActionIndex === 2)).toBe(true);
      expect(result.fhir.every(row => !row.timing && !row.doseAndRate?.length)).toBe(true);
    });
  }
  it("leaves a conjunction between the independently sourced temporal arguments", () => {
    const text = opening.replace(". Clean", " and clean") + " then avoid contact with eyes";
    const graph = parseSig(text, { locale: "en" }).meta.canonical!.clauses[0].instructionGraph!;
    expect(graph.actions.map(a => a.predicate.semanticClass)).toEqual(["cleanse", "cleanse", "avoidance"]);
    expect(graph.actions[0].args.find(a => a.relation === AdviceRelation.Before)?.text).toBe("rinse with water");
    expect(graph.actions[1].args.find(a => a.relation === AdviceRelation.After)?.text).toBe("rinse with clean water before shake bottle");
    expect(graph.relations?.some(r => r.kind === AdviceRelation.Then && r.fromActionIndex === 1 && r.toActionIndex === 2)).toBe(true);
  });
});
