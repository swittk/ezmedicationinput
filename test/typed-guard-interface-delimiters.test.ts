import { describe, expect, it } from "vitest";
import { AdviceRelation, parseSig } from "../src/index";
describe("Typed delimiters in native guard interfaces", () => {
  for (const [connector, relation] of [["and", "conjunction"], ["or", "disjunction"]] as const) {
    it("retains two independent guard owners across " + connector, () => {
      const input = "If irritated, clean skin after rinse with warm water " + connector +
        " if redness develops, wash hands after rinse with clean water.";
      const result = parseSig(input, { locale: "en" });
      const g = result.meta.canonical!.clauses[0].instructionGraph!;
      expect(g.actions).toHaveLength(2);
      expect(g.relations?.filter(r => r.kind === AdviceRelation.If).map(r => r.toActionIndex)).toEqual([0, 1]);
      expect(g.connectorSpans?.find(r => r.coordination)?.coordination).toBe(relation);
      expect(g.actions.map(a => a.args.find(x => x.relation === AdviceRelation.After)?.text))
        .toEqual(["rinse with warm water", "rinse with clean water"]);
    });
  }
});